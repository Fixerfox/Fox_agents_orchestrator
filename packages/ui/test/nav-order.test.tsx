// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { NavRail } from '../src/shell/NavRail';

describe('orden del rail [R32.13]', () => {
  it('[R32.13] [R126.5] Inicio y Chat preceden las secciones de trabajo sin reordenarlas', () => {
    render(<NavRail section="runs" onGo={vi.fn()} onHome={vi.fn()} onChat={vi.fn()} />);
    const names = within(screen.getByRole('navigation')).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['Inicio', 'Chat', 'Ejecuc.', 'Trabajos', 'Diseñador', 'Diagramas', 'Agentes', 'Conocim.', 'Versiones', 'Proyecto', 'Ajustes']);
  });
});
