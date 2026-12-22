"""Bounded public product-page reads, with DNS pinning and normal TLS checks."""
import hashlib
import http.client
import ipaddress
import re
import socket
import time
import zlib
from datetime import datetime, timezone
from urllib.parse import urlsplit, urlunsplit, urljoin

MAX_BYTES = 4 * 1024 * 1024


class ProductSourceError(ValueError):
    pass


def _public_ip(value):
    ip = ipaddress.ip_address(value)
    return (ip.is_global and not ip.is_multicast and not ip.is_reserved
        and not (ip.version == 6 and (ip.sixtofour or ip.teredo)))


def public_url(value):
    if not isinstance(value, str) or not value or len(value) > 2048 or re.search(r'[\x00-\x20\x7f\\]', value):
        raise ProductSourceError('상품 페이지 URL 형식을 확인하세요.')
    try:
        parts = urlsplit(value)
        if parts.scheme not in ('https', 'http') or not parts.hostname or parts.username or parts.password:
            raise ValueError()
        host = parts.hostname.encode('idna').decode('ascii').lower().rstrip('.')
        if parts.port not in (None, 443 if parts.scheme == 'https' else 80):
            raise ValueError()
        if host == 'localhost' or host.endswith(('.localhost', '.local', '.internal')):
            raise ValueError()
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            address = None
        if address and not _public_ip(host):
            raise ValueError()
        netloc = '[' + host + ']' if ':' in host else host
        return urlunsplit((parts.scheme, netloc, parts.path or '/', parts.query, ''))
    except (ValueError, UnicodeError):
        raise ProductSourceError('공개 HTTP/HTTPS 상품 페이지만 분석할 수 있습니다.') from None


def _address(host, port):
    try:
        answers = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        addresses = list(dict.fromkeys(row[4][0] for row in answers))
        if not addresses or any(not _public_ip(ip) for ip in addresses):
            raise ProductSourceError('공개 인터넷 주소의 상품 페이지만 분석할 수 있습니다.')
        return addresses[0]
    except (OSError, ValueError) as exc:
        if isinstance(exc, ProductSourceError):
            raise
        raise ProductSourceError('쇼핑몰 주소를 확인하지 못했습니다. 잠시 후 다시 시도하세요.') from None


def _connection(parts, address, timeout):
    # Dial the validated IP, while keeping the original HTTP Host and TLS SNI.
    # Do not use ambient proxies, cookies, credentials or a second hostname lookup.
    class PinnedHTTP(http.client.HTTPConnection):
        def connect(self):
            self.sock = socket.create_connection((address, self.port), self.timeout)

    class PinnedHTTPS(http.client.HTTPSConnection):
        def connect(self):
            sock = socket.create_connection((address, self.port), self.timeout)
            try:
                self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
            except Exception:
                sock.close()
                raise

    cls = PinnedHTTPS if parts.scheme == 'https' else PinnedHTTP
    return cls(parts.hostname, timeout=timeout)


def _fetch_product_source(url, *, image=False, video=False, json_source=False, video_max_bytes=64*1024**2):
    if type(video_max_bytes) is not int or not 1<=video_max_bytes<=128*1024**2:raise ProductSourceError('미디어 용량 제한을 확인하세요.')
    max_bytes = video_max_bytes if video else MAX_BYTES
    requested = public_url(url)
    current = requested
    deadline = time.monotonic() + 30
    seen = set()
    try:
        for _ in range(5):
            if current in seen or time.monotonic() >= deadline:
                raise ProductSourceError('상품 페이지 이동이 반복되거나 응답 시간이 초과됐습니다.')
            seen.add(current)
            parts = urlsplit(current)
            address = _address(parts.hostname, 443 if parts.scheme == 'https' else 80)
            connection = _connection(parts, address, max(.1, min(10, deadline - time.monotonic())))
            try:
                target = parts.path or '/'
                if parts.query:
                    target += '?' + parts.query
                # Percent-encode non-ASCII paths without changing signed query values.
                from urllib.parse import quote
                target = quote(target, safe="/%?=&:+,;@!$'()*[]~-._")
                connection.request('GET', target, headers={
                    'User-Agent': 'AIRStudioProductReader/1.0', 'Accept': 'application/json,text/javascript' if json_source else 'video/mp4' if video else 'image/jpeg,image/png,image/webp' if image else 'text/html,application/xhtml+xml',
                    'Accept-Encoding': 'identity', 'Connection': 'close'})
                response = connection.getresponse()
                if response.status in (301, 302, 303, 307, 308):
                    location = response.getheader('Location')
                    if not location:
                        raise ProductSourceError('상품 페이지 이동 주소를 확인하지 못했습니다.')
                    following = public_url(urljoin(current, location))
                    if parts.scheme == 'https' and urlsplit(following).scheme != 'https':
                        raise ProductSourceError('상품 페이지가 안전하지 않은 주소로 이동했습니다.')
                    current = following
                    continue
                if response.status in (401, 403, 429):
                    raise ProductSourceError('쇼핑몰에서 자동 접근을 제한했습니다. 상품 설명·사진을 직접 제공하거나 다른 공개 상품 URL을 사용하세요.')
                if response.status != 200:
                    raise ProductSourceError(f'상품 페이지를 읽지 못했습니다 (HTTP {response.status}).')
                content_type = response.getheader('Content-Type', '')
                allowed=('application/json','text/javascript','application/javascript') if json_source else ('video/mp4',) if video else ('image/jpeg','image/png','image/webp') if image else ('text/html','application/xhtml+xml')
                if content_type.split(';')[0].strip().lower() not in allowed:
                    raise ProductSourceError('상품 상세 HTML 페이지를 입력하세요.')
                length = response.getheader('Content-Length', '')
                if length.isdigit() and int(length) > max_bytes:
                    raise ProductSourceError('상품 페이지가 분석 용량 제한을 초과했습니다.')
                chunks, size = [], 0
                while True:
                    if time.monotonic() >= deadline:
                        raise ProductSourceError('상품 페이지 응답 시간이 초과됐습니다.')
                    chunk = response.read(min(65536, max_bytes + 1 - size))
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > max_bytes:
                        raise ProductSourceError('상품 페이지가 분석 용량 제한을 초과했습니다.')
                    chunks.append(chunk)
                raw = b''.join(chunks)
                encoding = response.getheader('Content-Encoding', '').lower().strip()
                if encoding in ('gzip', 'deflate'):
                    decoder = zlib.decompressobj(31 if encoding == 'gzip' else 15)
                    raw = decoder.decompress(raw, max_bytes + 1)
                    if len(raw) > max_bytes or not decoder.eof:
                        raise ProductSourceError('압축된 상품 페이지가 분석 용량 제한을 초과했습니다.')
                elif encoding not in ('', 'identity'):
                    raise ProductSourceError('쇼핑몰의 페이지 압축 형식을 지원하지 않습니다.')
                if image or video:
                    return {'raw':raw,'source':{'requested_url':requested,'final_url':current,'fetched_at':datetime.now(timezone.utc).isoformat(),'sha256':hashlib.sha256(raw).hexdigest(),'content_type':content_type,'bytes':len(raw),'acquisition':'public_video_no_login' if video else 'public_image_no_login'}}
                charset = re.search(r'charset=["\s\']*([\w-]+)', content_type, re.I)
                if not charset:
                    charset = re.search(r'charset=["\s\']*([\w-]+)', raw[:16384].decode('ascii', 'ignore'), re.I)
                codec = charset.group(1) if charset else 'utf-8'
                try:
                    html = raw.decode(codec, 'replace')
                except LookupError:
                    html = raw.decode('utf-8', 'replace')
                return {'html': html, 'raw': raw, 'source': {'requested_url': requested, 'final_url': current,
                    'fetched_at': datetime.now(timezone.utc).isoformat(), 'sha256': hashlib.sha256(raw).hexdigest(),
                    'content_type': content_type, 'bytes': len(raw), 'acquisition': 'public_html_no_login'}}
            finally:
                connection.close()
        raise ProductSourceError('상품 페이지 이동 횟수가 제한을 초과했습니다.')
    except ProductSourceError:
        raise
    except (OSError, http.client.HTTPException, zlib.error):
        raise ProductSourceError('상품 페이지에 연결하지 못했습니다. 로그인·접속 제한 또는 쇼핑몰 상태를 확인하세요.') from None


def fetch_product_page(url, *, prefer_product_api=False):
    if prefer_product_api:
        from worker.shopify_product_source import fetch_shopify_page
        source=fetch_shopify_page(url)
        if source:return source
    return _fetch_product_source(url)


def fetch_product_image(url):
    """Reuse the exact public-address, redirect, byte, timeout and TLS protections."""
    import io
    from PIL import Image
    result=_fetch_product_source(url,image=True)
    try:
        with Image.open(io.BytesIO(result['raw'])) as image:
            if image.format not in ('JPEG','PNG','WEBP') or min(image.size)<256 or image.width*image.height>20000000:
                raise ValueError('size/format')
            image.load();result['source'].update(width=image.width,height=image.height)
    except Exception as exc:
        raise ProductSourceError('상품 이미지의 실제 파일·해상도를 확인하지 못했습니다.') from exc
    result['source']['review_status']='downloaded_not_pixel_reviewed'
    return result


def fetch_product_video(url, *, max_bytes=64*1024**2):
    return _fetch_product_source(url, video=True, video_max_bytes=max_bytes)


def fetch_product_json(url):
    return _fetch_product_source(url,json_source=True)
