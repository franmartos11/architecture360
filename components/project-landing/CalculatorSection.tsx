import dynamic from 'next/dynamic';
// En un chunk aparte: trae zod (vía lib/financing) y solo hace falta si la
// sección está prendida. Importada estática, viajaba en el JS de todas las
// landings aunque el proyecto no tuviera calculadora.
const Calculator = dynamic(() => import('@/components/Calculator'));
import type { SectionProps } from './types';
import { calculatorModels } from './calculator-models';

export default function CalculatorSection({ project, typeConfig, locale = 'es' }: SectionProps) {
  if (!typeConfig.showCalculator) return null;
  return <Calculator projectSlug={project.slug} models={calculatorModels(project.units, typeConfig.unitIsLand, locale)} plansOnly={typeConfig.unitIsLand} />;
}
