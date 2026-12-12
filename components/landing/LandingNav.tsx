'use client';

import { useState } from 'react';
import { TransitionLink as Link } from '@/components/ui/TransitionUtils';
import { Menu, X } from 'lucide-react';
import Collapse from '@/components/ui/Collapse';

const ANCHOR_LINKS = [
  { href: '#producto', label: 'Cómo se ve' },
  { href: '#tipos', label: 'Tipos de desarrollo' },
  { href: '#asistente', label: 'Asistente IA' },
  { href: '#tablero', label: 'Tablero' },
  { href: '#preguntas', label: 'Preguntas' },
];

export default function LandingNav() {
  const [open, setOpen] = useState(false);

  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-[#F5F6F3]/85 backdrop-blur-xl border-b border-[#DFE3DE]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-brand-400 flex items-center justify-center text-brand-900 font-bold text-sm">
              A
            </div>
            <span className="font-display font-bold tracking-tight text-[#1B1E1C]">Atrium</span>
          </Link>

          <nav className="hidden xl:flex items-center gap-8">
            {ANCHOR_LINKS.map((link) => (
              <a key={link.href} href={link.href} className="text-sm text-[#5C625E] hover:text-[#1B1E1C] transition-colors">
                {link.label}
              </a>
            ))}
          </nav>

          <div className="hidden md:flex items-center gap-3">
            <Link href="/admin/login" className="text-sm text-[#5C625E] hover:text-[#1B1E1C] transition-colors px-3 py-2">
              Ingresar
            </Link>
            <Link href="/admin/signup" className="px-4 py-2 rounded-lg bg-brand-700 text-white text-sm font-medium hover:bg-brand-800 transition-colors">
              Probar gratis
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? 'Cerrar menú' : 'Abrir menú'}
            aria-expanded={open}
            aria-controls="landing-menu-movil"
            className="xl:hidden p-2 text-[#2F3431] hover:text-[#1B1E1C]"
          >
            {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Panel a lo ancho bajo la barra (no flota): Collapse, no Popover. */}
      <Collapse open={open} className="xl:hidden">
        <div id="landing-menu-movil" className="border-t border-[#DFE3DE] bg-white px-4 py-4 flex flex-col gap-1">
          {ANCHOR_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setOpen(false)}
              className="text-sm text-[#5C625E] hover:text-[#1B1E1C] py-2.5"
            >
              {link.label}
            </a>
          ))}
          <div className="flex items-center gap-3 mt-3 pt-3 border-t border-[#DFE3DE]">
            <Link href="/admin/login" className="flex-1 text-center text-sm text-[#5C625E] border border-[#C5CCC6] rounded-lg py-2.5">
              Ingresar
            </Link>
            <Link href="/admin/signup" className="flex-1 text-center text-sm font-medium bg-brand-700 text-white rounded-lg py-2.5">
              Probar gratis
            </Link>
          </div>
        </div>
      </Collapse>
    </header>
  );
}
