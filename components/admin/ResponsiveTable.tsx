import { Fragment, type ReactNode } from 'react';

export interface ResponsiveTableColumn<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
}

/**
 * Tabla del panel: `<table>` semántica desde `sm`; debajo, una lista de
 * tarjetas armadas por `card(row)`. Encabezado gray-50, divisores gray-100.
 */
export default function ResponsiveTable<T>({ rows, columns, card, empty, rowKey, expanded }: {
  rows: T[];
  columns: ResponsiveTableColumn<T>[];
  card: (row: T) => ReactNode;
  empty?: ReactNode;
  rowKey: (row: T) => string;
  /** Detalle que se abre bajo la fila (solo en la tabla; en tarjetas lo arma `card`). null = cerrado. */
  expanded?: (row: T) => ReactNode;
}) {
  if (rows.length === 0) return <>{empty ?? null}</>;
  return (
    <>
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-left">
          <thead>
            <tr>
              {columns.map(c => (
                <th key={c.key} scope="col" className={`px-4 py-2.5 text-xs font-medium text-gray-500 bg-gray-50 border-b border-gray-200 whitespace-nowrap text-left ${c.className ?? ''}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const extra = expanded?.(row);
              return (
                <Fragment key={rowKey(row)}>
                  <tr className="[&:last-child>td]:border-b-0">
                    {columns.map(c => (
                      <td key={c.key} className={`px-4 py-3 text-sm font-normal text-gray-900 align-middle border-b border-gray-100 ${c.className ?? ''}`}>
                        {c.cell(row)}
                      </td>
                    ))}
                  </tr>
                  {extra && (
                    <tr className="[&:last-child>td]:border-b-0">
                      <td colSpan={columns.length} className="px-4 pb-4 pt-0 text-sm text-gray-900 border-b border-gray-100">{extra}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="sm:hidden m-0 p-0 list-none flex flex-col gap-2.5">
        {rows.map(row => (
          <li key={rowKey(row)}>{card(row)}</li>
        ))}
      </ul>
    </>
  );
}
