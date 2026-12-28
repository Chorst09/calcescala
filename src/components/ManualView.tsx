import React, { useMemo } from 'react';
import { ArrowRight, BookOpenText } from 'lucide-react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import manual from '../content/manual/manual.md?raw';
import type { WorkspaceTab } from '../types/wfm';
import { cardClass, headCellClass, secondaryButtonClass } from './simple/ui';

const IMAGES = import.meta.glob<string>('../content/manual/*.webp', {
  eager: true,
  import: 'default',
});

/** No texto, um link para "#tela-team" vira um botão que abre a tela "team". */
const SCREEN_LINK = '#tela-';

const SECTIONS = [...manual.matchAll(/^## (.+)$/gm)].map((m) => m[1]);

const sectionId = (title: string) =>
  `manual-${title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')}`;

/** A barra do topo é fixa e, no celular, cobre boa parte da tela. */
function scrollToSection(title: string) {
  const heading = document.getElementById(sectionId(title));
  if (!heading) return;
  const barHeight = document.querySelector('header')?.offsetHeight ?? 0;
  window.scrollTo({
    top: heading.getBoundingClientRect().top + window.scrollY - barHeight,
    behavior: 'smooth',
  });
}

const linkClass =
  'font-semibold text-emerald-700 dark:text-emerald-400 hover:underline';

export const ManualView: React.FC<{
  onNavigate: (tab: WorkspaceTab) => void;
}> = ({ onNavigate }) => {
  const components = useMemo<Components>(
    () => ({
      h2: ({ children }) => (
        <h2
          id={sectionId(String(children))}
          className="border-t border-slate-200 dark:border-slate-800 pt-6 mt-8 text-lg font-bold text-slate-900 dark:text-white"
        >
          {children}
        </h2>
      ),
      h3: ({ children }) => (
        <h3 className="pt-3 text-base font-bold text-slate-900 dark:text-white">
          {children}
        </h3>
      ),
      ol: ({ children }) => (
        <ol className="list-decimal space-y-1.5 pl-6">{children}</ol>
      ),
      ul: ({ children }) => (
        <ul className="list-disc space-y-1.5 pl-6">{children}</ul>
      ),
      strong: ({ children }) => (
        <strong className="font-semibold text-slate-900 dark:text-white">
          {children}
        </strong>
      ),
      blockquote: ({ children }) => (
        <blockquote className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-950/40">
          {children}
        </blockquote>
      ),
      table: ({ children }) => (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">{children}</table>
        </div>
      ),
      th: ({ children }) => <th className={headCellClass}>{children}</th>,
      td: ({ children }) => (
        <td className="border-t border-slate-200 dark:border-slate-800 px-2 py-2 align-top first:font-medium first:text-slate-900 dark:first:text-white">
          {children}
        </td>
      ),
      img: ({ src, alt }) => (
        <img
          src={IMAGES[`../content/manual/${src}`]}
          alt={alt}
          loading="lazy"
          className="mx-auto max-h-[32rem] max-w-full rounded-lg border border-slate-200 dark:border-slate-700"
        />
      ),
      a: ({ href = '', children }) =>
        href.startsWith(SCREEN_LINK) ? (
          <button
            type="button"
            onClick={() =>
              onNavigate(href.slice(SCREEN_LINK.length) as WorkspaceTab)
            }
            className={`${secondaryButtonClass} no-print`}
          >
            {children}
            <ArrowRight className="w-4 h-4" />
          </button>
        ) : (
          <a href={href} className={linkClass}>
            {children}
          </a>
        ),
    }),
    [onNavigate]
  );

  return (
    <div className={`${cardClass} max-w-4xl`}>
      <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
        <BookOpenText className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
        Manual de uso
      </h1>
      <nav aria-label="Partes do manual" className="mt-4 no-print">
        <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
          {SECTIONS.map((title) => (
            <li key={title}>
              <button
                type="button"
                onClick={() => scrollToSection(title)}
                className={`${linkClass} text-left cursor-pointer`}
              >
                {title}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-5 space-y-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <Markdown remarkPlugins={[remarkGfm]} components={components}>
          {manual}
        </Markdown>
      </div>
    </div>
  );
};
