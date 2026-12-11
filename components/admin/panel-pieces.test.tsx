// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { useState } from 'react';
import { Badge, IconButton } from './panel-ui';
import ResponsiveTable from './ResponsiveTable';
import Sheet from './Sheet';

afterEach(cleanup);

describe('Badge / IconButton', () => {
  it('Badge muestra el texto y el punto opcional', () => {
    const { container } = render(<Badge tone="danger" dot>Vencida</Badge>);
    expect(screen.getByText('Vencida')).toBeTruthy();
    expect(container.querySelector('span span')).toBeTruthy();
  });
  it('IconButton: botón sin href, link externo con target _blank', () => {
    const onClick = vi.fn();
    const { rerender } = render(<IconButton label="Editar" onClick={onClick}>x</IconButton>);
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(onClick).toHaveBeenCalled();
    rerender(<IconButton label="Abrir" href="https://a.com">x</IconButton>);
    const a = screen.getByRole('link', { name: 'Abrir' });
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
  });
});

describe('ResponsiveTable', () => {
  const rows = [{ id: 'a', n: 'Uno' }, { id: 'b', n: 'Dos' }];
  it('renderiza tabla y tarjetas, y el vacío', () => {
    const { rerender } = render(
      <ResponsiveTable rows={rows} rowKey={r => r.id} columns={[{ key: 'n', header: 'Nombre', cell: r => r.n }]} card={r => <span>card {r.n}</span>} empty={<p>Nada</p>} />,
    );
    expect(screen.getByRole('columnheader', { name: 'Nombre' })).toBeTruthy();
    expect(screen.getByText('card Uno')).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(3);
    rerender(<ResponsiveTable rows={[]} rowKey={(r: { id: string }) => r.id} columns={[]} card={() => null} empty={<p>Nada</p>} />);
    expect(screen.getByText('Nada')).toBeTruthy();
  });
});

describe('Sheet', () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Abrir</button>
        <Sheet open={open} onClose={() => setOpen(false)} title="Detalle"><input aria-label="Campo" /></Sheet>
      </>
    );
  }
  it('no renderiza cerrado; abre con foco adentro, Escape cierra y devuelve el foco', () => {
    render(<Harness />);
    expect(screen.queryByRole('dialog')).toBeNull();
    const opener = screen.getByText('Abrir');
    opener.focus();
    fireEvent.click(opener);
    const dlg = screen.getByRole('dialog', { name: 'Detalle' });
    expect(dlg.getAttribute('aria-modal')).toBe('true');
    expect(dlg.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
  it('el clic en el fondo cierra', () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('Abrir'));
    fireEvent.click(document.querySelector('[data-sheet-overlay]')!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
