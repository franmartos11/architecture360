'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';

// Puente entre un botón del chat puesto en la página (en el celular, el de la
// barra fija de la ficha de unidad) y el ChatWidget, que se carga aparte y
// lleva su propio estado de abierto.
// - abrirChat(): pide abrirlo. Si el widget todavía no montó (se carga
//   diferido), el pedido queda pendiente y lo toma al montar.
// - useBotonChatEnPagina(): lo registra ese botón; mientras esté montado, el
//   widget no muestra su burbuja flotante (taparía la barra).

type Abrir = () => void;

let abridor: Abrir | null = null;
let pendiente = false;

export function abrirChat() {
  if (abridor) abridor();
  else pendiente = true;
}

/** Lo usa el ChatWidget: recibe los pedidos de abrir (también uno pendiente). */
export function useAbrirChat(abrir: Abrir) {
  const ultimo = useRef(abrir);
  useEffect(() => {
    ultimo.current = abrir;
  });
  useEffect(() => {
    const llamar = () => ultimo.current();
    abridor = llamar;
    if (pendiente) {
      pendiente = false;
      llamar();
    }
    return () => {
      if (abridor === llamar) abridor = null;
    };
  }, []);
}

let botonesEnPagina = 0;
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach(l => l());
const suscribir = (l: () => void) => {
  oyentes.add(l);
  return () => {
    oyentes.delete(l);
  };
};

/** Lo usa el botón de la página para avisar que está. */
export function useBotonChatEnPagina() {
  useEffect(() => {
    botonesEnPagina += 1;
    avisar();
    return () => {
      botonesEnPagina -= 1;
      avisar();
    };
  }, []);
}

/** Lo usa el ChatWidget: ¿hay un botón del chat en la página? */
export function useHayBotonChatEnPagina() {
  return useSyncExternalStore(suscribir, () => botonesEnPagina > 0, () => false);
}
