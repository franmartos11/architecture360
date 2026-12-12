import { TransitionLink as Link } from '@/components/ui/TransitionUtils';

export default function LandingFooter() {
  return (
    <footer className="border-t border-[#DFE3DE] px-4 sm:px-6 lg:px-8 py-10">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-md bg-brand-400 flex items-center justify-center text-brand-900 font-bold text-xs">
            A
          </div>
          <span className="text-sm text-[#878D89]">© {new Date().getFullYear()} Atrium</span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
          <a href="#producto" className="text-sm text-[#878D89] hover:text-[#1B1E1C] transition-colors">
            Producto
          </a>
          <a href="#asistente" className="text-sm text-[#878D89] hover:text-[#1B1E1C] transition-colors">
            Asistente
          </a>
          <a href="#preguntas" className="text-sm text-[#878D89] hover:text-[#1B1E1C] transition-colors">
            Preguntas
          </a>
          <Link href="/admin/login" className="text-sm text-[#878D89] hover:text-[#1B1E1C] transition-colors">
            Ingresar
          </Link>
          <Link href="/admin/signup" className="text-sm text-[#878D89] hover:text-[#1B1E1C] transition-colors">
            Probar 30 días gratis
          </Link>
        </div>
      </div>
    </footer>
  );
}
