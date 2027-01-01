import { tx } from '@/i18n'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'

/** Public plan facts set in the platform console (Free limits, Pro price and features). */
export interface PublicPlans {
  free_limits: Record<string, number>
  limit_labels: Record<string, string>
  pro: { amount: number; currency: string; period: string }
  pro_features: Record<string, string>
  grace_days: number
}

export function usePlans() {
  return useQuery<PublicPlans>({ queryKey: ['public-plans'], queryFn: async () => (await api.get('/auth/signup/plans')).data, staleTime: 5 * 60_000 })
}

/** Page sections, in order. Drives the top menu, the dot navigation and the footer. */
export const SECTIONS = [
  { id: 'top', label: tx('landing:overview'), menu: false },
  { id: 'tour', label: tx('landing:tour'), menu: true },
  { id: 'search', label: tx('landing:search'), menu: false },
  { id: 'renewals', label: tx('landing:renewals'), menu: false },
  { id: 'languages', label: tx('landing:languages'), menu: false },
  { id: 'features', label: tx('landing:features'), menu: true },
  { id: 'clips', label: tx('landing:inAction'), menu: false },
  { id: 'how', label: tx('landing:howItWorks'), menu: true },
  { id: 'pricing', label: tx('landing:pricing'), menu: true },
  { id: 'faq', label: tx('landing:faq'), menu: true },
  { id: 'start', label: tx('landing:getStarted'), menu: false },
] as const
export type SectionId = (typeof SECTIONS)[number]['id']
export const MENU = SECTIONS.filter((s) => s.menu)

/** Sections without their own menu item light up the one they belong to. */
const MENU_PARENT: Record<string, SectionId> = { search: 'features', renewals: 'features', languages: 'features', clips: 'features' }
/** The menu item to highlight while `section` is on screen; none for the intro and the closing banner. */
export const menuFor = (section: string) => MENU_PARENT[section] ?? MENU.find((m) => m.id === section)?.id

/** Real screens and clips from the made-up "Northwind Trading" showcase workspace (app/tools/showcase.py). */
export const SHOT = (name: string) => `/landing/${name}.webp`
export const CLIP = (name: string) => `/landing/clip-${name}.gif`

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' })
}

/** True while the element is on screen (or once it has been, with `once`). */
export function useInView<T extends Element>(once = false) {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') { setSeen(true); return }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setSeen(true); if (once) io.disconnect() } else if (!once) setSeen(false)
    }, { threshold: 0.25 })
    io.observe(el)
    return () => io.disconnect()
  }, [once])
  return [ref, seen] as const
}

/** The section crossing a band of the screen: the middle by default, or e.g. near the top for long documents. */
export function useActiveSection(ids: readonly string[], rootMargin = '-45% 0px -50% 0px') {
  const [active, setActive] = useState(ids[0])
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => {
      const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
      if (hit) setActive(hit.target.id)
    }, { rootMargin })
    ids.forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el) })
    return () => io.disconnect()
  }, [ids, rootMargin])
  return active
}

/** True once the page has scrolled past `px`. */
export function useScrolledPast(px: number) {
  const [past, setPast] = useState(false)
  useEffect(() => {
    const on = () => setPast(window.scrollY > px)
    on(); window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [px])
  return past
}

/** Opens a screen or clip full size (the lightbox lives on the page). */
export const ZoomContext = createContext<(src: string, alt: string) => void>(() => {})
export const useZoom = () => useContext(ZoomContext)
