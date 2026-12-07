'use client'
import {createContext,useContext} from 'react'
import type {SupportedLocale} from '@/lib/i18n'
import {chatUiText} from '@/lib/stdAiChatLocale'
export const ChatLocaleContext=createContext<SupportedLocale>('ko')
export function useChatUi(){const locale=useContext(ChatLocaleContext);return {locale,ui:(key:unknown)=>chatUiText(locale,key)}}
