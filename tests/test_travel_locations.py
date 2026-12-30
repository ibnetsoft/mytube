import unittest

from worker.travel_locations import distance, places


class NearbyTests(unittest.TestCase):
    def test_live_evidence_distance_and_duplicates(self):
        def location(name, lat):
            return dict(name=name, lat=lat, lon=126, facts="해안과 산책로")

        packet = dict(
            places=[
                location("바위섬", 33.03),
                location("바위 섬", 33.03),
                location("그늘숲", 33.04),
                location("없는곳", 33.02),
                location("먼지역", 34),
                location("위치오류", 93),
            ]
        )
        home, stops = places(
            {"geo": {"lat": 33, "lon": 126}},
            packet,
            [
                {
                    "text": "바위 섬, 그늘숲, 먼지역, 위치오류",
                    "refs": [{"url": "https://example.org/"}],
                }
            ],
        )
        self.assertEqual([x["name"] for x in stops], ["바위섬", "그늘숲"])
        self.assertAlmostEqual(distance(home, (33, 126)), 0)
        self.assertTrue(3 < stops[0]["km"] < 4)

    def test_missing_evidence_does_not_create_stops(self):
        _, stops = places(
            {},
            {
                "hotel": [35, 129],
                "places": [dict(name="공원", lat=35.1, lon=129, facts="경치")],
            },
            [dict(text="공원", refs=[])],
        )
        self.assertFalse(stops)
