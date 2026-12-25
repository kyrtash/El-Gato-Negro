import { useEffect, useRef, useState } from 'react';
import {
  ASSET_LICENSE_REGISTRY,
  CHARACTER_BIBLE,
  LOCATIONS_PROPS_BIBLE,
  SHOTS,
  type ShotSpec,
  STUDIO_DEPARTMENTS,
  verifyFullLiteraryCoverage,
} from '../studio/productionData';
import {
  type ElGatoNegroEdition,
  INTEGRAL_PDF_SHOTS,
  INTEGRAL_PDF_TOTAL_DURATION,
  PDF_PARAGRAPH_BLUEPRINTS,
  verifyPdfEditionCoverage,
} from '../studio/elGatoNegroPdfEdition';
import type { LiteraryProductionPackage } from '../factory/types';

interface LiterarySourcePayload {
  title: string;
  totalLines: number;
  lines: string[];
}

interface LiteraryBiblesPanelProps {
  currentLineRange: [number, number];
  onSeekToShot: (tStart: number) => void;
  edition?: ElGatoNegroEdition;
  activeShots?: ShotSpec[];
  onSelectEdition?: (ed: ElGatoNegroEdition) => void;
  activeBookPackage?: LiteraryProductionPackage | null;
  onLoadBookPackage?: (pkg: LiteraryProductionPackage) => void;
  onResetToFlagship?: () => void;
}

export function LiteraryBiblesPanel({
  currentLineRange,
  onSeekToShot,
  edition = 'integral_v2',
  activeShots = INTEGRAL_PDF_SHOTS,
  onSelectEdition,
  activeBookPackage = null,
  onLoadBookPackage,
  onResetToFlagship,
}: LiteraryBiblesPanelProps) {
  const [subTab, setSubTab] = useState<'texto' | 'personajes' | 'escenarios' | 'licencias' | 'departamentos'>('texto');
  const [source, setSource] = useState<LiterarySourcePayload | null>(null);
  const [sourceError, setSourceError] = useState<string | null>(null);

  const [bookTitle, setBookTitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState('');
  const [bookRawText, setBookRawText] = useState('');
  const [analyzingBook, setAnalyzingBook] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/literary-source')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: LiterarySourcePayload) => {
        if (active) setSource(data);
      })
      .catch((err) => {
        if (active) setSourceError(err instanceof Error ? err.message : 'No se pudo cargar el texto fuente');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAnalyzeCustomBook = async () => {
    if (!bookRawText.trim() || analyzingBook) return;
    setAnalyzingBook(true);
    setAnalyzeError(null);
    try {
      const res = await fetch('/api/books/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: bookRawText,
          title: bookTitle.trim() || undefined,
          author: bookAuthor.trim() || undefined,
        }),
      });
      const data = (await res.json()) as LiteraryProductionPackage & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      onLoadBookPackage?.(data);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'No se pudo analizar la obra literaria.');
    } finally {
      setAnalyzingBook(false);
    }
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    setBookRawText(text);
    if (!bookTitle.trim()) {
      setBookTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const classicCoverage = verifyFullLiteraryCoverage(SHOTS);
  const pdfCoverage = verifyPdfEditionCoverage(edition === 'integral_v2' ? activeShots : INTEGRAL_PDF_SHOTS);
  const shotsForBreakdown = activeShots.length > 0 ? activeShots : edition === 'classic' ? SHOTS : INTEGRAL_PDF_SHOTS;
  const activeShotsDurationSec = shotsForBreakdown[shotsForBreakdown.length - 1]?.tEnd ?? INTEGRAL_PDF_TOTAL_DURATION;

  return (
    <section aria-label="Biblias de producción y fidelidad literaria" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2A2D35] pb-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#ECE8DF]">
            Biblias de Producción y Fidelidad Literaria
          </h2>
          <p className="mt-1 text-sm text-[#A8A399]">
            {activeBookPackage
              ? `Obra personalizada activa: ${activeBookPackage.title} (${activeBookPackage.author}) · ${activeBookPackage.coveredLines}/${activeBookPackage.totalLines} líneas (${activeBookPackage.coveragePercent}%) · ${activeBookPackage.chapterCount} capítulos · ${activeBookPackage.sceneCount} escenas (${Math.round(activeBookPackage.estimatedTotalDurationSec)}s)`
              : edition === 'integral_v2'
              ? `Edición Integral PDF verificada: ${pdfCoverage.coveredLines}/${pdfCoverage.totalLines} párrafos literarios (${pdfCoverage.coveragePercent}%) · ${pdfCoverage.totalWords} palabras íntegras · ${pdfCoverage.chapterCount} capítulos · ${Math.round(activeShotsDurationSec)}s`
              : `Versión Antigua Clásica: ${classicCoverage.coveredLines} de ${classicCoverage.totalLines} líneas narrativas (${classicCoverage.coveragePercent}%) · ${classicCoverage.chapterCount} capítulos · ${shotsForBreakdown.length} planos (${Math.round(activeShotsDurationSec)}s)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#1A1C21] p-1 border border-[#2A2D35]">
          {(
            [
              ['texto', 'Texto y Fidelidad'],
              ['personajes', 'Personajes'],
              ['escenarios', 'Escenarios y Utilería'],
              ['departamentos', 'Departamentos'],
              ['licencias', 'Licencias'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === key
                  ? 'bg-[#B84432] text-[#FAF7F2]'
                  : 'text-[#B5B0A6] hover:text-[#ECE8DF]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Multi-Work Literary Production Factory Ingestion Bar */}
      <div className="rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#ECE8DF]">
              Fábrica Cinematográfica Literaria Multi-Obra (Texto completo sin resúmenes)
            </h3>
            <p className="mt-1 text-xs text-[#A8A399]">
              Carga o pega el texto íntegro de cualquier libro (.txt) para generar escenas 3D, personajes, atmósferas y duración proporcional real. El sistema espera tu elección de obra para la siguiente producción.
            </p>
          </div>
          {activeBookPackage && onResetToFlagship && (
            <button
              type="button"
              onClick={onResetToFlagship}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] whitespace-nowrap shrink-0"
            >
              Volver a obra insignia (El gato negro)
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="text"
            aria-label="Título de la obra"
            placeholder="Título del libro (opcional)"
            value={bookTitle}
            onChange={(e) => setBookTitle(e.target.value)}
            className="rounded-md border border-[#2E323C] bg-[#121316] px-3 py-2 text-xs text-[#ECE8DF]"
          />
          <input
            type="text"
            aria-label="Autor de la obra"
            placeholder="Autor (opcional)"
            value={bookAuthor}
            onChange={(e) => setBookAuthor(e.target.value)}
            className="rounded-md border border-[#2E323C] bg-[#121316] px-3 py-2 text-xs text-[#ECE8DF]"
          />
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,text/plain"
              className="hidden"
              onChange={(e) => void handleFileUpload(e.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-2 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] whitespace-nowrap shrink-0"
            >
              Subir archivo .txt
            </button>
            <button
              type="button"
              disabled={analyzingBook || bookRawText.trim().length < 20}
              onClick={() => void handleAnalyzeCustomBook()}
              className="flex-1 px-3 py-2 text-xs font-semibold rounded-md bg-[#B84432] text-[#FAF7F2] hover:bg-[#a13a2a] disabled:opacity-50 whitespace-nowrap"
            >
              {analyzingBook ? 'Analizando obra...' : 'Generar película 3D'}
            </button>
          </div>
        </div>

        <textarea
          aria-label="Texto literario completo para adaptar"
          rows={3}
          placeholder="Pega aquí el texto completo del libro (capítulos, diálogos, descripciones de lugares y acciones)..."
          value={bookRawText}
          onChange={(e) => setBookRawText(e.target.value)}
          className="w-full rounded-md border border-[#2E323C] bg-[#121316] px-3 py-2 text-xs text-[#ECE8DF] placeholder:text-[#7E7970]"
        />

        {analyzeError && <p className="text-xs text-[#E07A5F]">{analyzeError}</p>}

        {activeBookPackage && (
          <div className="rounded border border-[#2E323C] bg-[#121316] p-3 text-xs text-[#C8C2B8] flex flex-wrap items-center justify-between gap-3">
            <span>
              Producción generada: <strong className="text-[#FAF7F2]">{activeBookPackage.title}</strong> ·{' '}
              {activeBookPackage.scenes.length} escenas · {activeBookPackage.characters.length} personajes ·{' '}
              {activeBookPackage.locations.length} escenarios · {activeBookPackage.props.length} utilería ·{' '}
              Cobertura {activeBookPackage.coveragePercent}%
            </span>
            <button
              type="button"
              onClick={() => onSeekToShot(0)}
              className="px-2.5 py-1 text-xs font-semibold rounded bg-[#B84432] text-[#FAF7F2] hover:bg-[#a13a2a]"
            >
              Ver en Estudio 3D
            </button>
          </div>
        )}
      </div>

      {subTab === 'texto' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base font-semibold text-[#ECE8DF]">
                  {activeBookPackage
                    ? `Guion Íntegro Generado (${activeBookPackage.title})`
                    : edition === 'integral_v2'
                    ? 'PDF Íntegro Original · Freeditorial (42 párrafos)'
                    : 'Manuscrito Clásico Original (El gato negro)'}
                </h3>
                {!activeBookPackage && onSelectEdition && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectEdition('integral_v2')}
                      className={`px-2.5 py-1 text-xs rounded border ${
                        edition === 'integral_v2'
                          ? 'border-[#B84432] bg-[#2B201E] text-[#FAF7F2] font-medium'
                          : 'border-[#2E323C] text-[#9E998F] hover:text-[#ECE8DF]'
                      }`}
                    >
                      Nueva Integral PDF (42 párr.)
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectEdition('classic')}
                      className={`px-2.5 py-1 text-xs rounded border ${
                        edition === 'classic'
                          ? 'border-[#B84432] bg-[#2B201E] text-[#FAF7F2] font-medium'
                          : 'border-[#2E323C] text-[#9E998F] hover:text-[#ECE8DF]'
                      }`}
                    >
                      Versión Antigua (24 planos)
                    </button>
                    <a
                      href="/assets/aistudio/2_El_gato_negro_0febedee.pdf"
                      target="_blank"
                      rel="noreferrer"
                      className="px-2.5 py-1 text-xs rounded border border-[#353944] text-[#E07A5F] hover:border-[#B84432]"
                    >
                      Abrir PDF adjunto
                    </a>
                  </div>
                )}
              </div>
              <span className="font-mono-tabular text-xs text-[#A8A399]">
                {edition === 'integral_v2' && !activeBookPackage
                  ? `Párrafo activo ${currentLineRange[0]}`
                  : `Líneas activas ${currentLineRange[0]}–${currentLineRange[1]}`}
              </span>
            </div>

            {activeBookPackage ? (
              <div className="max-h-[460px] overflow-y-auto pr-2 space-y-2.5 text-sm leading-relaxed">
                {activeBookPackage.scenes.map((sc) => {
                  const isActive =
                    sc.lineRange[0] <= currentLineRange[1] && sc.lineRange[1] >= currentLineRange[0];
                  return (
                    <div
                      key={sc.sceneIndex}
                      className={`flex items-start gap-3 px-3 py-2 rounded border ${
                        isActive
                          ? 'bg-[#2B201E] border-[#B84432]/60 text-[#FAF7F2]'
                          : 'bg-[#14161B] border-[#242730] text-[#C8C2B8]'
                      }`}
                    >
                      <span className="font-mono-tabular text-xs text-[#7E7970] w-14 shrink-0">
                        L.{sc.lineRange[0]}–{sc.lineRange[1]}
                      </span>
                      <div className="flex-1 space-y-1">
                        <p className="text-xs text-[#E07A5F] font-medium">
                          {sc.chapterTitle} · {sc.archetype} · {sc.shotSize}
                        </p>
                        <p>{sc.spokenText}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSeekToShot(sc.tStart)}
                        className="text-xs text-[#E07A5F] hover:underline whitespace-nowrap shrink-0"
                      >
                        Escena {sc.sceneIndex + 1}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : edition === 'integral_v2' ? (
              <div className="max-h-[460px] overflow-y-auto pr-2 space-y-2.5 text-sm leading-relaxed">
                {PDF_PARAGRAPH_BLUEPRINTS.map((bp, idx) => {
                  const matchingShot = shotsForBreakdown[idx] ?? INTEGRAL_PDF_SHOTS[idx];
                  const isActive =
                    bp.paragraphNumber >= currentLineRange[0] && bp.paragraphNumber <= currentLineRange[1];
                  return (
                    <div
                      key={bp.paragraphNumber}
                      className={`flex items-start gap-3 px-3 py-2.5 rounded border ${
                        isActive
                          ? 'bg-[#2B201E] border-[#B84432]/60 text-[#FAF7F2]'
                          : 'bg-[#14161B] border-[#242730] text-[#C8C2B8]'
                      }`}
                    >
                      <span className="font-mono-tabular text-xs text-[#7E7970] w-14 shrink-0">
                        Pág.{bp.pageNumber} · #{bp.paragraphNumber}
                      </span>
                      <div className="flex-1 space-y-1">
                        <p className="text-xs text-[#E07A5F] font-medium">
                          {bp.chapterTitle} · {bp.shotSize} · {bp.cameraMove.replace('_', ' ')}
                        </p>
                        <p>{bp.verbatimText}</p>
                      </div>
                      {matchingShot && (
                        <button
                          type="button"
                          onClick={() => onSeekToShot(matchingShot.tStart)}
                          className="text-xs text-[#E07A5F] hover:underline whitespace-nowrap shrink-0"
                        >
                          Plano {matchingShot.shotNumber}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                {sourceError && (
                  <p className="text-sm text-[#E07A5F] py-4">Error al leer el archivo literario: {sourceError}</p>
                )}
                {!source && !sourceError && (
                  <p className="text-sm text-[#A8A399] py-4">Cargando texto íntegro desde el repositorio...</p>
                )}
                {source && (
                  <div className="max-h-[460px] overflow-y-auto pr-2 space-y-1.5 text-sm leading-relaxed">
                    {source.lines.map((lineText, idx) => {
                      const lineNo = idx + 1;
                      const isActive = lineNo >= currentLineRange[0] && lineNo <= currentLineRange[1];
                      const matchingShot = SHOTS.find(
                        (s) => lineNo >= s.lineRange[0] && lineNo <= s.lineRange[1]
                      );
                      return (
                        <div
                          key={lineNo}
                          className={`flex items-baseline gap-3 px-2.5 py-1 rounded ${
                            isActive ? 'bg-[#2B201E] text-[#FAF7F2]' : 'text-[#C8C2B8]'
                          }`}
                        >
                          <span className="font-mono-tabular text-xs text-[#7E7970] w-8 shrink-0 text-right">
                            {lineNo}
                          </span>
                          <span className="flex-1">{lineText || ' '}</span>
                          {matchingShot && lineNo === matchingShot.lineRange[0] && (
                            <button
                              type="button"
                              onClick={() => onSeekToShot(matchingShot.tStart)}
                              className="text-xs text-[#E07A5F] hover:underline whitespace-nowrap shrink-0"
                            >
                              Plano {matchingShot.shotNumber}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="lg:col-span-5 rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-4">
            <h3 className="text-base font-semibold text-[#ECE8DF]">
              Jerarquía de Fidelidad y Trazabilidad por Capítulo
            </h3>
            <p className="text-xs text-[#A8A399] leading-relaxed">
              Prioridad aplicada: 1. Hechos/diálogos explícitos · 2. Reglas y cronología del libro · 3. Inferencias respaldadas · 4. Traducción visual coherente · 5. Ambientación complementaria.
            </p>
            <div className="max-h-[380px] overflow-y-auto divide-y divide-[#262930]">
              {activeBookPackage
                ? Array.from(new Set(activeBookPackage.scenes.map((s) => s.chapterId))).map((chId) => {
                    const chScenes = activeBookPackage.scenes.filter((s) => s.chapterId === chId);
                    const first = chScenes[0];
                    const last = chScenes[chScenes.length - 1];
                    return (
                      <div key={chId} className="py-3 flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium text-[#ECE8DF]">{first.chapterTitle}</p>
                          <p className="mt-0.5 text-xs text-[#9E998F] font-mono-tabular">
                            Líneas {first.lineRange[0]}–{last.lineRange[1]} · {chScenes.length}{' '}
                            {chScenes.length === 1 ? 'escena' : 'escenas'} · {Math.round(last.tEnd - first.tStart)}s
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSeekToShot(first.tStart)}
                          className="px-2.5 py-1 text-xs font-medium rounded border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] whitespace-nowrap shrink-0"
                        >
                          Ver escena
                        </button>
                      </div>
                    );
                  })
                : Array.from(new Set(shotsForBreakdown.map((s) => s.chapterId))).map((chId) => {
                    const chShots = shotsForBreakdown.filter((s) => s.chapterId === chId);
                    const first = chShots[0];
                    const last = chShots[chShots.length - 1];
                    return (
                      <div key={chId} className="py-3 flex items-start justify-between gap-4">
                        <div>
                          <p className="text-sm font-medium text-[#ECE8DF]">{first.chapterTitle}</p>
                          <p className="mt-0.5 text-xs text-[#9E998F] font-mono-tabular">
                            {edition === 'integral_v2' ? 'Párr.' : 'Líneas'} {first.lineRange[0]}–{last.lineRange[1]} · {chShots.length}{' '}
                            {chShots.length === 1 ? 'plano' : 'planos'} · {Math.round(last.tEnd - first.tStart)}s
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSeekToShot(first.tStart)}
                          className="px-2.5 py-1 text-xs font-medium rounded border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] whitespace-nowrap shrink-0"
                        >
                          Ver escena
                        </button>
                      </div>
                    );
                  })}
            </div>
          </div>
        </div>
      )}

      {subTab === 'personajes' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {CHARACTER_BIBLE.map((ch) => (
            <article key={ch.id} className="rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-2.5">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-base font-semibold text-[#ECE8DF]">{ch.name}</h3>
                <span className="text-xs text-[#A8A399]">{ch.role}</span>
              </div>
              <p className="text-xs text-[#C8C2B8]">
                <strong className="text-[#ECE8DF]">Vestuario y aspecto:</strong> {ch.wardrobe}
              </p>
              <p className="text-xs text-[#C8C2B8]">
                <strong className="text-[#ECE8DF]">Arco dramático:</strong> {ch.arc}
              </p>
              <p className="text-xs text-[#A8A399]">
                <strong className="text-[#ECE8DF]">Voz / Registro:</strong> {ch.voiceProfile}
              </p>
              <ul className="pt-2 border-t border-[#262930] space-y-1 text-xs text-[#9E998F]">
                {ch.continuityStates.map((st, idx) => (
                  <li key={idx}>· {st}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}

      {subTab === 'escenarios' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {LOCATIONS_PROPS_BIBLE.map((item) => (
            <article key={item.id} className="rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-2">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-base font-semibold text-[#ECE8DF]">{item.name}</h3>
                <span className="text-xs text-[#A8A399]">
                  {item.type} · {item.chapters}
                </span>
              </div>
              <p className="text-xs text-[#C8C2B8]">{item.visualSpec}</p>
              <p className="text-xs text-[#9E998F] pt-1 border-t border-[#262930]">
                <strong className="text-[#ECE8DF]">Regla de continuidad:</strong> {item.continuityRule}
              </p>
            </article>
          ))}
        </div>
      )}

      {subTab === 'departamentos' && (
        <div className="rounded-lg border border-[#2A2D35] bg-[#181A1F] divide-y divide-[#262930]">
          {STUDIO_DEPARTMENTS.map((dept) => (
            <div key={dept.department} className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-[#ECE8DF]">{dept.department}</h3>
                <p className="text-xs text-[#A8A399]">{dept.roles}</p>
                <p className="text-xs text-[#C8C2B8] pt-1">{dept.responsibility}</p>
              </div>
              <span className="text-xs font-medium text-[#52B788] whitespace-nowrap shrink-0">
                {dept.status}
              </span>
            </div>
          ))}
        </div>
      )}

      {subTab === 'licencias' && (
        <div className="rounded-lg border border-[#2A2D35] bg-[#181A1F] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#2A2D35] text-[#A8A399]">
              <tr>
                <th className="py-3 px-4 font-medium">Activo / Módulo</th>
                <th className="py-3 px-4 font-medium">Categoría</th>
                <th className="py-3 px-4 font-medium">Origen</th>
                <th className="py-3 px-4 font-medium">Licencia</th>
                <th className="py-3 px-4 font-medium">Notas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262930] text-[#C8C2B8]">
              {ASSET_LICENSE_REGISTRY.map((rec) => (
                <tr key={rec.id} className="hover:bg-[#1E2027]">
                  <td className="py-3 px-4 font-medium text-[#ECE8DF]">{rec.assetName}</td>
                  <td className="py-3 px-4">{rec.category}</td>
                  <td className="py-3 px-4 font-mono-tabular">{rec.source}</td>
                  <td className="py-3 px-4 text-[#52B788] font-medium">{rec.license}</td>
                  <td className="py-3 px-4 text-[#9E998F]">{rec.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
