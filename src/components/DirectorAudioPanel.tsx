import {
  AUDIENCE_CALIBRATION,
  type AudienceMode,
  DIRECTING_PROFILES,
  type LookPreset,
  type SetId,
  type ShotSpec,
} from '../studio/productionData';
import {
  type AudioMixSettings,
  type FoleyCueKind,
  SPEAKER_VOICE_CAST,
} from '../studio/audioEngine';
import { PHOTOGRAPHY_PROFILES } from '../cinema/photographyAndMontage';
import type {
  DirectorExecutionSnapshot,
  ModelCapabilityReport,
  PhotographyProfileId,
} from '../cinema/types';
import type { SequenceMode } from '../studio/timeline';

interface DirectorAudioPanelProps {
  profileId: string;
  onChangeProfile: (id: string) => void;
  audienceMode: AudienceMode;
  onChangeAudience: (mode: AudienceMode) => void;
  lookPreset: LookPreset;
  onChangeLook: (look: LookPreset) => void;
  photographyProfile: PhotographyProfileId | 'auto';
  onChangePhotographyProfile: (profile: PhotographyProfileId | 'auto') => void;
  sequenceMode: SequenceMode;
  directorSnapshot: DirectorExecutionSnapshot | null;
  actorCapabilities: ModelCapabilityReport[];
  aiPlanningBusy: boolean;
  aiPlanStatus: string | null;
  aiPlanError: string | null;
  onRunAiDirectorPlan: () => void;
  audioMix: AudioMixSettings;
  onChangeAudioMix: (next: AudioMixSettings) => void;
  onTestFoley: (kind: FoleyCueKind) => void;
  onPreviewAmbience: (setId: SetId) => void;
  onPreviewVoice: (speaker: ShotSpec['speaker']) => void;
}

export function DirectorAudioPanel({
  profileId,
  onChangeProfile,
  audienceMode,
  onChangeAudience,
  lookPreset,
  onChangeLook,
  photographyProfile,
  onChangePhotographyProfile,
  sequenceMode,
  directorSnapshot,
  actorCapabilities,
  aiPlanningBusy,
  aiPlanStatus,
  aiPlanError,
  onRunAiDirectorPlan,
  audioMix,
  onChangeAudioMix,
  onTestFoley,
  onPreviewAmbience,
  onPreviewVoice,
}: DirectorAudioPanelProps) {
  const activeBeat = directorSnapshot?.beat;
  const activeSpeakerKey =
    directorSnapshot?.activeSpeaker && directorSnapshot.activeSpeaker !== 'crowd'
      ? directorSnapshot.activeSpeaker
      : 'narrator';
  const activeSpeakerBehavior = activeBeat?.actors[activeSpeakerKey];
  const activeListenerBehavior = directorSnapshot?.activeListener
    ? activeBeat?.actors[directorSnapshot.activeListener]
    : undefined;
  const inspectorSample = actorCapabilities.slice(0, 3);

  return (
    <section aria-label="Dirección artística, estilos y sonido" className="space-y-6">
      <div className="border-b border-[#2A2D35] pb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#ECE8DF]">
            Director Cinematográfico IA, Fotografía y Mezcla Sonora
          </h2>
          <p className="mt-1 text-sm text-[#A8A399]">
            Cuatro departamentos coordinados (Cámara, Actores, Escena, Fotografía y Montaje) sobre la fidelidad integral de El gato negro.
          </p>
        </div>
        <button
          type="button"
          disabled={aiPlanningBusy || sequenceMode === 'demo_30s'}
          onClick={onRunAiDirectorPlan}
          className="px-4 py-2 text-xs font-semibold rounded-md bg-[#B84432] text-[#FAF7F2] hover:bg-[#a13a2a] disabled:opacity-45 whitespace-nowrap shrink-0"
        >
          {aiPlanningBusy ? 'Planificando escena...' : 'Planificar escena con Director IA'}
        </button>
      </div>

      {/* 4 Coordinated Director Departments + 7 Photography Profiles */}
      <div className="rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#262930] pb-3">
          <div>
            <h3 className="text-base font-semibold text-[#ECE8DF]">
              Dirección Cinematográfica Activa ({sequenceMode === 'demo_30s' ? 'Secuencia Demo 30s' : 'Obra Completa'})
            </h3>
            <p className="text-xs text-[#A8A399]">
              {activeBeat ? activeBeat.scene.beatTitle : 'En espera del visor 3D'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="photography-profile-select" className="text-xs font-medium text-[#A8A399]">
              Perfil fotográfico y DOF
            </label>
            <select
              id="photography-profile-select"
              value={photographyProfile}
              onChange={(e) => onChangePhotographyProfile(e.target.value as PhotographyProfileId | 'auto')}
              className="rounded-md border border-[#2E323C] bg-[#121316] px-3 py-1.5 text-xs text-[#ECE8DF]"
            >
              <option value="auto">Automático según escena</option>
              {Object.values(PHOTOGRAPHY_PROFILES).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {(aiPlanStatus || aiPlanError) && (
          <p className={`text-xs ${aiPlanError ? 'text-[#E07A5F]' : 'text-[#52B788]'}`}>
            {aiPlanError || aiPlanStatus}
          </p>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded border border-[#262930] bg-[#121316] p-3.5 space-y-1">
            <p className="font-semibold text-[#E07A5F]">
              1. {profileId === 'hitchcock_suspense' ? 'Cámara · Alfred Hitchcock' : 'Director de Cámara'}
            </p>
            <p className="text-[#ECE8DF] font-mono-tabular">
              {directorSnapshot ? `${directorSnapshot.shotType} · ${directorSnapshot.movement}` : 'PG · dolly_in'}
            </p>
            <p className="text-[#9E998F]">
              Óptica {activeBeat?.camera.lensMm ?? 35}mm · Foco {directorSnapshot?.focusDistance.toFixed(2) ?? '2.40'}m
              {activeBeat?.camera.focusSubject
                ? ` (${activeBeat.camera.focusSubject}${
                    activeBeat.camera.rackToSubject ? ` → ${activeBeat.camera.rackToSubject}` : ''
                  })`
                : ''}
            </p>
          </div>

          <div className="rounded border border-[#262930] bg-[#121316] p-3.5 space-y-1">
            <p className="font-semibold text-[#E07A5F]">2. Director de Actores</p>
            <p className="text-[#ECE8DF]">
              Hablante: {activeSpeakerBehavior?.emotion ?? 'tension'} ({activeSpeakerBehavior?.gestureKind ?? 'conversational'})
            </p>
            <p className="text-[#9E998F]">
              {activeListenerBehavior
                ? `Interlocutor: ${activeListenerBehavior.emotion} (${activeListenerBehavior.roleInBeat})`
                : 'Monólogo con seguimiento ocular y mandíbula'}
            </p>
          </div>

          <div className="rounded border border-[#262930] bg-[#121316] p-3.5 space-y-1">
            <p className="font-semibold text-[#E07A5F]">3. Director de Escena</p>
            <p className="text-[#ECE8DF]">
              Turno: {directorSnapshot?.activeSpeaker ?? 'narrator'}
              {directorSnapshot?.activeListener ? ` → ${directorSnapshot.activeListener}` : ''}
            </p>
            <p className="text-[#9E998F]">
              {directorSnapshot?.choreographyStage
                ? `Coreografía 5 etapas: ${directorSnapshot.choreographyStage}`
                : `Eje 180° bloqueado (${activeBeat?.scene.axisLineDeg ?? 18}°)`}
            </p>
          </div>

          <div className="rounded border border-[#262930] bg-[#121316] p-3.5 space-y-1">
            <p className="font-semibold text-[#E07A5F]">4. Fotografía y Montaje</p>
            <p className="text-[#ECE8DF]">
              {PHOTOGRAPHY_PROFILES[directorSnapshot?.photographyProfile ?? 'suspense']?.label ?? 'Suspense Gótico'}
            </p>
            <p className="text-[#9E998F] line-clamp-2">
              {activeBeat?.photography.cutMotivation ?? 'Corte motivado por acción y mirada.'}
            </p>
          </div>
        </div>

        {inspectorSample.length > 0 && (
          <div className="pt-2 border-t border-[#262930] space-y-2">
            <p className="text-xs font-medium text-[#A8A399]">
              Inspección técnica real de modelos (ActorPerformanceEngine + AnimationMixer)
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px]">
              {inspectorSample.map((cap) => (
                <div key={cap.id} className="rounded border border-[#262930] bg-[#121316] p-2.5 space-y-0.5">
                  <p className="font-semibold text-[#ECE8DF]">
                    Modelo «{cap.id}» · {cap.partCount} piezas / {cap.jointCount} nodos
                  </p>
                  <p className="text-[#9E998F]">
                    Mandíbula y cejas articuladas: {cap.hasArticulatedJaw && cap.hasArticulatedBrows ? 'Sí' : 'Parcial'} · Clips: {cap.availableClips.length} emociones
                  </p>
                  <p className="text-[#8D887F]">
                    Esqueleto externo: {cap.hasSkeleton ? `Sí (${cap.skeletonBoneCount})` : 'No (rig jerárquico 3D)'} · Morphs: {cap.morphTargetNames.length}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          <h3 className="text-base font-semibold text-[#ECE8DF]">Biblioteca de Perfiles de Dirección</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {DIRECTING_PROFILES.map((prof) => {
              const selected = prof.id === profileId;
              return (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => onChangeProfile(prof.id)}
                  className={`text-left rounded-lg border p-4 space-y-2 transition-colors ${
                    selected
                      ? 'border-[#B84432] bg-[#1F1817]'
                      : 'border-[#2A2D35] bg-[#181A1F] hover:border-[#3A3E4A]'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-[#ECE8DF]">{prof.name}</span>
                    <span className="text-xs text-[#E07A5F]">
                      {prof.isPrimaryProposal ? 'Principal' : 'Alternativo'}
                    </span>
                  </div>
                  <p className="text-xs text-[#A8A399]">{prof.genre}</p>
                  <p className="text-xs text-[#C8C2B8] leading-relaxed">{prof.atmosphere}</p>
                  <p className="text-xs text-[#8D887F] pt-1 border-t border-[#262930]">
                    Ritmo: {prof.editingRhythm}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-4">
            <h3 className="text-base font-semibold text-[#ECE8DF]">Look Render de Diorama y Público Objetivo</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#A8A399]" htmlFor="look-preset-select">
                  Look visual de Diorama
                </label>
                <select
                  id="look-preset-select"
                  value={lookPreset}
                  onChange={(e) => onChangeLook(e.target.value as LookPreset)}
                  className="w-full rounded-md border border-[#2E323C] bg-[#121316] px-3 py-2 text-xs text-[#ECE8DF]"
                >
                  <option value="cinematic">Cinematográfico PBR (Normal + AO + Bokeh + ACES)</option>
                  <option value="pixel">Pixel (64 colores + Bayer 8×8 + tinta Sobel)</option>
                  <option value="stroked-toon">Stroked Toon (4 bandas + contorno 3D)</option>
                  <option value="pixel-stroke">Pixel + Stroke (híbrido baja resolución)</option>
                </select>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#A8A399]" htmlFor="audience-mode-select">
                  Calibración por público objetivo
                </label>
                <select
                  id="audience-mode-select"
                  value={audienceMode}
                  onChange={(e) => onChangeAudience(e.target.value as AudienceMode)}
                  className="w-full rounded-md border border-[#2E323C] bg-[#121316] px-3 py-2 text-xs text-[#ECE8DF]"
                >
                  {Object.entries(AUDIENCE_CALIBRATION).map(([k, info]) => (
                    <option key={k} value={k}>
                      {info.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-xs text-[#C8C2B8]">
              {AUDIENCE_CALIBRATION[audienceMode].summary} · {AUDIENCE_CALIBRATION[audienceMode].paceLabel}
            </p>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-5">
          <div>
            <h3 className="text-base font-semibold text-[#ECE8DF]">Consola de Sonido, Voces y Música</h3>
            <p className="mt-1 text-xs text-[#A8A399]">
              Control independiente de música de cámara en Re menor, efectos Foley acústicos y reparto vocal diferenciado.
            </p>
          </div>

          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label htmlFor="mix-master" className="text-[#C8C2B8]">
                  Volumen Maestro
                </label>
                <span className="font-mono-tabular text-[#ECE8DF]">
                  {Math.round(audioMix.masterVolume * 100)}%
                </span>
              </div>
              <input
                id="mix-master"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioMix.masterVolume}
                onChange={(e) => onChangeAudioMix({ ...audioMix, masterVolume: Number(e.target.value) })}
                className="w-full accent-[#B84432]"
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#262930]">
              <label htmlFor="mix-music-toggle" className="text-xs font-medium text-[#ECE8DF]">
                Música de cámara y latido dramático (Re menor)
              </label>
              <input
                id="mix-music-toggle"
                type="checkbox"
                checked={audioMix.musicEnabled}
                onChange={(e) => onChangeAudioMix({ ...audioMix, musicEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#B84432]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label htmlFor="mix-music-vol" className="text-[#C8C2B8]">
                  Nivel de Música
                </label>
                <span className="font-mono-tabular text-[#ECE8DF]">
                  {audioMix.musicEnabled ? `${Math.round(audioMix.musicVolume * 100)}%` : 'Silenciada'}
                </span>
              </div>
              <input
                id="mix-music-vol"
                type="range"
                min={0}
                max={1}
                step={0.05}
                disabled={!audioMix.musicEnabled}
                value={audioMix.musicVolume}
                onChange={(e) => onChangeAudioMix({ ...audioMix, musicVolume: Number(e.target.value) })}
                className="w-full accent-[#B84432]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label htmlFor="mix-foley-vol" className="text-[#C8C2B8]">
                  Nivel de Efectos de Sonido (Foley)
                </label>
                <span className="font-mono-tabular text-[#ECE8DF]">
                  {Math.round(audioMix.foleyVolume * 100)}%
                </span>
              </div>
              <input
                id="mix-foley-vol"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioMix.foleyVolume}
                onChange={(e) => onChangeAudioMix({ ...audioMix, foleyVolume: Number(e.target.value) })}
                className="w-full accent-[#B84432]"
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#262930]">
              <label htmlFor="mix-ambience-toggle" className="text-xs font-medium text-[#ECE8DF]">
                Sonido ambiental por escenario
              </label>
              <input
                id="mix-ambience-toggle"
                type="checkbox"
                checked={audioMix.ambienceEnabled !== false}
                onChange={(e) => onChangeAudioMix({ ...audioMix, ambienceEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#B84432]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label htmlFor="mix-ambience-vol" className="text-[#C8C2B8]">
                  Nivel de Ambiente Atmosférico
                </label>
                <span className="font-mono-tabular text-[#ECE8DF]">
                  {audioMix.ambienceEnabled !== false
                    ? `${Math.round((audioMix.ambienceVolume ?? 0.45) * 100)}%`
                    : 'Silenciado'}
                </span>
              </div>
              <input
                id="mix-ambience-vol"
                type="range"
                min={0}
                max={1}
                step={0.05}
                disabled={audioMix.ambienceEnabled === false}
                value={audioMix.ambienceVolume ?? 0.45}
                onChange={(e) => onChangeAudioMix({ ...audioMix, ambienceVolume: Number(e.target.value) })}
                className="w-full accent-[#B84432]"
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#262930]">
              <label htmlFor="mix-narration-toggle" className="text-xs font-medium text-[#ECE8DF]">
                Voces diferenciadas y narración dramatizada
              </label>
              <input
                id="mix-narration-toggle"
                type="checkbox"
                checked={audioMix.narrationEnabled}
                onChange={(e) => onChangeAudioMix({ ...audioMix, narrationEnabled: e.target.checked })}
                className="h-4 w-4 accent-[#B84432]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <label htmlFor="mix-voice-vol" className="text-[#C8C2B8]">
                  Nivel de Voces
                </label>
                <span className="font-mono-tabular text-[#ECE8DF]">
                  {audioMix.narrationEnabled ? `${Math.round(audioMix.voiceVolume * 100)}%` : 'Silenciadas'}
                </span>
              </div>
              <input
                id="mix-voice-vol"
                type="range"
                min={0}
                max={1}
                step={0.05}
                disabled={!audioMix.narrationEnabled}
                value={audioMix.voiceVolume}
                onChange={(e) => onChangeAudioMix({ ...audioMix, voiceVolume: Number(e.target.value) })}
                className="w-full accent-[#B84432]"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-[#262930] space-y-2.5">
            <p className="text-xs font-medium text-[#A8A399]">Reparto vocal diferenciado (audición)</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {Object.values(SPEAKER_VOICE_CAST).map((vc) => (
                <button
                  key={vc.speaker}
                  type="button"
                  onClick={() => onPreviewVoice(vc.speaker)}
                  className="text-left rounded border border-[#353944] bg-[#121316] p-2.5 hover:border-[#B84432] transition-colors space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#ECE8DF]">{vc.speaker}</span>
                    <span className="text-[11px] text-[#E07A5F]">Escuchar</span>
                  </div>
                  <p className="text-[11px] text-[#9E998F] leading-snug">{vc.description}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-[#262930] space-y-2">
            <p className="text-xs font-medium text-[#A8A399]">Ambientes atmosféricos por escenario (audición)</p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['cell', 'Calabozo y goteo'],
                  ['parlor', 'Salón y hogar'],
                  ['garden', 'Jardín nocturno'],
                  ['fire', 'Incendio voraz'],
                  ['ruins', 'Ruinas y ceniza'],
                  ['tavern', 'Bodegón / Taberna'],
                  ['cellar', 'Sótano húmedo'],
                ] as const
              ).map(([setId, label]) => (
                <button
                  key={setId}
                  type="button"
                  onClick={() => onPreviewAmbience(setId)}
                  className="px-2.5 py-1.5 text-xs rounded border border-[#353944] text-[#ECE8DF] hover:border-[#B84432]"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-[#262930] space-y-2">
            <p className="text-xs font-medium text-[#A8A399]">Prueba de efectos de sonido acústicos (Foley)</p>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['quill', 'Pluma y tintero'],
                  ['drip', 'Gota en celda'],
                  ['purr', 'Ronroneo / Maullido'],
                  ['birds', 'Pájaros del salón'],
                  ['glass', 'Botella y cristal'],
                  ['hearth', 'Hogar cálido'],
                  ['fire', 'Fuego y chasquidos'],
                  ['slash', 'Navaja / Corte'],
                  ['wind', 'Viento nocturno'],
                  ['creak', 'Crujido madera'],
                  ['rope', 'Cuerda tensa'],
                  ['tavern', 'Jarras y barril'],
                  ['crowd', 'Murmullo multitud'],
                  ['bell', 'Campana fúnebre'],
                  ['footstep', 'Pasos escalera'],
                  ['axe', 'Golpe de hacha'],
                  ['trowel', 'Paleta y yeso'],
                  ['tap', 'Bastón en muro'],
                  ['collapse', 'Derrumbe muro'],
                  ['scratch', 'Garras y aliento'],
                  ['heartbeat', 'Latido tenso'],
                  ['shriek', 'Alarido final'],
                ] as const
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => onTestFoley(kind)}
                  className="px-2.5 py-1.5 text-xs rounded border border-[#353944] text-[#ECE8DF] hover:border-[#B84432]"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
