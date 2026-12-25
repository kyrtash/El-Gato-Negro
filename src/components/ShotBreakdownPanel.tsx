import { useMemo, useState } from 'react';
import { SHOTS, type ShotSpec } from '../studio/productionData';
import { buildHitchcockDirectedBeats, isHitchcockProfile } from '../cinema/hitchcockDirector';

interface ShotBreakdownPanelProps {
  shots?: ShotSpec[];
  activeShotId: string;
  profileId?: string;
  onSelectShot: (shot: ShotSpec) => void;
}

export function ShotBreakdownPanel({
  shots = SHOTS,
  activeShotId,
  profileId,
  onSelectShot,
}: ShotBreakdownPanelProps) {
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const hitchcockActive = isHitchcockProfile(profileId);

  const hitchcockByShot = useMemo(() => {
    if (!hitchcockActive) return null;
    const beats = buildHitchcockDirectedBeats(shots, 'auto', 'auto');
    const grouped = new Map<string, typeof beats>();
    for (const b of beats) {
      const list = grouped.get(b.parentShotId) ?? [];
      list.push(b);
      grouped.set(b.parentShotId, list);
    }
    return grouped;
  }, [hitchcockActive, shots]);

  const chapters = useMemo(
    () =>
      Array.from(new Set(shots.map((s) => s.chapterId))).map((id) => ({
        id,
        title: shots.find((s) => s.chapterId === id)?.chapterTitle ?? `Capítulo ${id}`,
      })),
    [shots]
  );

  const filteredShots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shots.filter((s) => {
      if (chapterFilter !== 'all' && String(s.chapterId) !== chapterFilter) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.spokenText.toLowerCase().includes(q) ||
        s.dramaticObjective.toLowerCase().includes(q) ||
        s.chapterTitle.toLowerCase().includes(q)
      );
    });
  }, [shots, chapterFilter, search]);

  return (
    <section aria-label="Plan de rodaje y desglose por planos" className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#2A2D35] pb-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#ECE8DF]">
            Desglose y Plan de Rodaje ({shots.length} planos{hitchcockActive ? ' · Dir. Alfred Hitchcock' : ''})
          </h2>
          <p className="mt-1 text-sm text-[#A8A399]">
            {hitchcockActive
              ? 'Planificación de cámaras, lentes y enfoques dirigida por Alfred Hitchcock respetando la duración de cada narración.'
              : 'Cada plano está vinculado a su pasaje literario, objetivo dramático, encuadre f(t), iluminación y regla de continuidad.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="sr-only" htmlFor="shot-chapter-filter">
            Filtrar por capítulo
          </label>
          <select
            id="shot-chapter-filter"
            value={chapterFilter}
            onChange={(e) => setChapterFilter(e.target.value)}
            className="rounded-md border border-[#2E323C] bg-[#181A1F] px-3 py-2 text-xs text-[#ECE8DF]"
          >
            <option value="all">Todos los capítulos (12)</option>
            {chapters.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.title}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="shot-search-input">
            Buscar plano o diálogo
          </label>
          <input
            id="shot-search-input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar plano, acción o cita..."
            className="rounded-md border border-[#2E323C] bg-[#181A1F] px-3 py-2 text-xs text-[#ECE8DF] placeholder-[#7B766D] w-56"
          />
        </div>
      </div>

      {filteredShots.length === 0 ? (
        <div className="rounded-lg border border-[#2A2D35] bg-[#181A1F] p-8 text-center space-y-3">
          <p className="text-sm text-[#C8C2B8]">No hay planos que coincidan con el filtro aplicado.</p>
          <button
            type="button"
            onClick={() => {
              setChapterFilter('all');
              setSearch('');
            }}
            className="px-4 py-2 text-xs font-medium rounded-md bg-[#2A2D35] text-[#ECE8DF] hover:bg-[#353944]"
          >
            Restablecer filtros
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredShots.map((shot) => {
            const isActive = shot.id === activeShotId;
            const hitchBeats = hitchcockByShot?.get(shot.id) ?? null;
            return (
              <article
                key={shot.id}
                className={`rounded-lg border p-4 transition-colors ${
                  isActive
                    ? 'border-[#B84432] bg-[#1F1817]'
                    : 'border-[#2A2D35] bg-[#181A1F] hover:border-[#3A3E4A]'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#A8A399]">
                      <span className="font-mono-tabular font-semibold text-[#ECE8DF]">
                        Plano {String(shot.shotNumber).padStart(2, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{shot.chapterTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {shot.tStart.toFixed(1)}s – {shot.tEnd.toFixed(1)}s
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        Líneas {shot.lineRange[0]}–{shot.lineRange[1]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {hitchBeats
                          ? hitchBeats
                              .map((b) => `${b.camera.shotType} (${b.camera.movement}, ${b.camera.lensMm ?? 35}mm)`)
                              .join(' → ')
                          : `${shot.shotSize} / ${shot.cameraMove.replace('_', ' ')}`}
                      </span>
                    </div>

                    <h3 className="text-base font-semibold text-[#ECE8DF]">{shot.title}</h3>
                    <p className="text-xs text-[#C8C2B8] leading-relaxed">
                      <strong className="text-[#ECE8DF]">{shot.speaker}:</strong>{' '}
                      {shot.spokenText.startsWith('«') ? shot.spokenText : `«${shot.spokenText}»`}
                    </p>
                    <p className="text-xs text-[#9E998F]">
                      <strong className="text-[#C8C2B8]">Objetivo:</strong> {shot.dramaticObjective}
                    </p>
                    {hitchBeats && (
                      <p className="text-xs text-[#E07A5F]">
                        <strong>Puesta en escena Hitchcock:</strong>{' '}
                        {hitchBeats.map((b) => b.photography.cutMotivation).join(' · ')}
                      </p>
                    )}
                    <p className="text-xs text-[#8D887F]">
                      <strong className="text-[#A8A399]">Continuidad:</strong> {shot.continuityNote} ·{' '}
                      <strong className="text-[#A8A399]">Foley:</strong> {shot.foleyCues.join(', ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectShot(shot)}
                      className={`px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                        isActive
                          ? 'bg-[#B84432] text-[#FAF7F2]'
                          : 'border border-[#353944] text-[#ECE8DF] hover:border-[#B84432]'
                      }`}
                    >
                      {isActive ? 'En visor 3D' : 'Ir al plano'}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
