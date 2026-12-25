import type {
  ActorEmotion,
  CinemaShotType,
  DirectedBeat,
  PhotographyProfileId,
} from '../cinema/types';
import type { LightingMood, SetId } from '../studio/productionData';
import { estimateNarrationDurationSec } from '../studio/narrationTiming';
import type {
  AdaptiveBookFactoryOptions,
  AnalyzedFact,
  BookCharacterSpec,
  BookDialogueSegment,
  BookLocationSpec,
  BookPropSpec,
  BookSceneUnit,
  EnvironmentArchetype,
  LiteraryProductionPackage,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function countWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

function detectLanguage(text: string): 'es' | 'en' | 'other' {
  const sample = text.slice(0, 4000).toLowerCase();
  const esHits = (sample.match(/\b(el|la|los|las|que|una|con|por|para|pero|como|había|dijo)\b/g) || []).length;
  const enHits = (sample.match(/\b(the|and|that|with|for|was|were|said|from|into|have)\b/g) || []).length;
  if (esHits >= enHits && esHits >= 3) return 'es';
  if (enHits > esHits && enHits >= 3) return 'en';
  return 'other';
}

const ARCHETYPE_RULES: Array<{
  archetype: EnvironmentArchetype;
  setId: SetId;
  label: string;
  mood: LightingMood;
  weather: BookLocationSpec['weather'];
  pattern: RegExp;
}> = [
  {
    archetype: 'interior_cell',
    setId: 'cell',
    label: 'Celda o calabozo',
    mood: 'cell_beam',
    weather: 'interior_damp',
    pattern: /\b(celda|calabozo|prisi[oó]n|c[aá]rcel|rejas|grilletes|pat[ií]bulo|cadalso|dungeon|cell|prison)\b/i,
  },
  {
    archetype: 'interior_cellar',
    setId: 'cellar',
    label: 'Sótano o cripta subterránea',
    mood: 'cellar_cold',
    weather: 'interior_damp',
    pattern: /\b(s[oó]tano|bodega|cripta|b[oó]veda|subterr[aá]neo|cellar|vault|basement)\b/i,
  },
  {
    archetype: 'subterranean_cave',
    setId: 'cellar',
    label: 'Cueva o gruta natural',
    mood: 'cellar_cold',
    weather: 'interior_damp',
    pattern: /\b(cueva|gruta|caverna|estalactita|abismo|cave|cavern|grotto)\b/i,
  },
  {
    archetype: 'interior_tavern',
    setId: 'tavern',
    label: 'Taberna o posada',
    mood: 'tavern_murk',
    weather: 'interior_warm',
    pattern: /\b(taberna|posada|cantina|bodeg[oó]n|mostrador|tonel|tavern|inn|pub|bar)\b/i,
  },
  {
    archetype: 'exterior_ruins',
    setId: 'ruins',
    label: 'Ruinas humeantes',
    mood: 'ash_dawn',
    weather: 'dawn_ash',
    pattern: /\b(ruinas|escombros|cenizas|muro calcinado|derrumbe|incendio|llamas|fuego|ruins|ashes|fire|flames)\b/i,
  },
  {
    archetype: 'exterior_forest',
    setId: 'garden',
    label: 'Bosque profundo',
    mood: 'moonlit_garden',
    weather: 'mist',
    pattern: /\b(bosque|selva|arboleda|sendero|pinos|robles|ramas|ra[ií]ces|forest|woods|trees|jungle)\b/i,
  },
  {
    archetype: 'exterior_garden',
    setId: 'garden',
    label: 'Jardín o huerto exterior',
    mood: 'moonlit_garden',
    weather: 'mist',
    pattern: /\b(jard[ií]n|huerto|patio|verja|arbusto|noche|luna|garden|orchard|yard|courtyard)\b/i,
  },
  {
    archetype: 'exterior_city',
    setId: 'tavern',
    label: 'Ciudad y calles',
    mood: 'nightmare_blue',
    weather: 'rain',
    pattern: /\b(ciudad|calle|plaza|avenida|edificios|fachadas|farol|adoquines|city|street|town|alley)\b/i,
  },
  {
    archetype: 'natural_landscape',
    setId: 'garden',
    label: 'Paisaje natural abierto',
    mood: 'ash_dawn',
    weather: 'clear_night',
    pattern: /\b(monta[nñ]a|r[ií]o|valle|colina|acantilado|mar|lago|llanura|mountain|river|valley|sea|lake)\b/i,
  },
  {
    archetype: 'interior_manor',
    setId: 'parlor',
    label: 'Salón o interior doméstico',
    mood: 'warm_hearth',
    weather: 'interior_warm',
    pattern: /\b(sal[oó]n|casa|hogar|chimenea|habitaci[oó]n|cuarto|alcoba|biblioteca|mesa|parlor|room|house|library|chamber)\b/i,
  },
];

function classifyEnvironment(chunk: string): {
  archetype: EnvironmentArchetype;
  setId: SetId;
  label: string;
  lightingMood: LightingMood;
  weather: BookLocationSpec['weather'];
  matchedExplicit: boolean;
} {
  for (const rule of ARCHETYPE_RULES) {
    if (rule.pattern.test(chunk)) {
      return {
        archetype: rule.archetype,
        setId: rule.setId,
        label: rule.label,
        lightingMood: rule.mood,
        weather: rule.weather,
        matchedExplicit: true,
      };
    }
  }
  return {
    archetype: 'interior_manor',
    setId: 'parlor',
    label: 'Estancia narrativa principal',
    lightingMood: 'warm_hearth',
    weather: 'interior_warm',
    matchedExplicit: false,
  };
}

function inferEmotion(text: string): { emotion: ActorEmotion; intensity: number } {
  const low = text.toLowerCase();
  if (/\b(terror|horror|espanto|pavor|monstruo|cad[aá]ver|alarido|grito|abismo|dread|scream|horror)\b/.test(low)) {
    return { emotion: 'miedo', intensity: 0.96 };
  }
  if (/\b(furia|rabia|ira|odio|hacha|golpe|sangre|cortaplumas|mat[eé]|fury|rage|blood|kill)\b/.test(low)) {
    return { emotion: 'ira', intensity: 0.92 };
  }
  if (/\b(p[aá]nico|huye|corre|incendio|fuego|derrumbe|panic|fire|run)\b/.test(low)) {
    return { emotion: 'desesperacion', intensity: 0.9 };
  }
  if (/\b(llanto|l[aá]grimas|triste|dolor|remordimiento|culpa|morir|tears|sorrow|guilt)\b/.test(low)) {
    return { emotion: 'tristeza', intensity: 0.72 };
  }
  if (/\b(ternura|amor|cari[nñ]o|fiel|feliz|alegria|amigo|love|gentle|kind)\b/.test(low)) {
    return { emotion: 'alegria', intensity: 0.45 };
  }
  if (/\b(frialdad|tranquilo|orgullo|sonrisa|calm|cold|smug)\b/.test(low)) {
    return { emotion: 'determinacion', intensity: 0.58 };
  }
  if (/\b(misterio|sombra|extra[nñ]o|inquieto|silencio|shadow|strange|silence)\b/.test(low)) {
    return { emotion: 'desconfianza', intensity: 0.68 };
  }
  return { emotion: 'tension', intensity: 0.58 };
}

function extractDialogues(lines: string[], startLine: number): BookDialogueSegment[] {
  const segs: BookDialogueSegment[] = [];
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const isDash = /^[—–-]/.test(trimmed);
    const quoteMatch = trimmed.match(/[«"]([^»"]{4,})[»"]/);
    if (isDash || quoteMatch) {
      const text = quoteMatch ? quoteMatch[1] : trimmed.replace(/^[—–-]\s*/, '');
      const emo = inferEmotion(text);
      segs.push({
        lineNumber: startLine + idx,
        speaker: isDash ? 'Interlocutor' : 'Cita directa',
        text,
        isDirectQuote: true,
        emotionHint: emo.emotion,
      });
    }
  });
  return segs;
}

const KNOWN_PROPS: Array<{ id: string; name: string; category: BookPropSpec['category']; rx: RegExp }> = [
  { id: 'lantern', name: 'Farol / Lámpara', category: 'hand_prop', rx: /\b(farol|l[aá]mpara|vela|cirio|antorcha|lantern|candle|torch)\b/i },
  { id: 'manuscript', name: 'Manuscrito / Libro / Carta', category: 'hand_prop', rx: /\b(manuscrito|carta|libro|diario|papel|pluma|letter|book|paper|quill)\b/i },
  { id: 'blade', name: 'Cuchillo / Espada / Daga', category: 'hand_prop', rx: /\b(cuchillo|cortaplumas|navaja|daga|espada|knife|dagger|sword)\b/i },
  { id: 'axe', name: 'Hacha / Herramienta pesada', category: 'hand_prop', rx: /\b(hacha|martillo|pico|pala|axe|hammer)\b/i },
  { id: 'bottle', name: 'Botella / Copa / Licor', category: 'hand_prop', rx: /\b(botella|copa|vino|ginebra|vaso|bottle|wine|glass)\b/i },
  { id: 'rope', name: 'Cuerda / Lazo', category: 'symbolic', rx: /\b(cuerda|lazo|soga|nudo|rope|noose)\b/i },
  { id: 'key', name: 'Llave / Cerradura', category: 'hand_prop', rx: /\b(llave|cerradura|candado|key|lock)\b/i },
  { id: 'wall_masonry', name: 'Muro / Ladrillos / Puerta', category: 'architectural', rx: /\b(muro|pared|ladrillos|puerta|ventana|escalera|wall|brick|door|window|stairs)\b/i },
];

const CHAPTER_HEADING_RX =
  /^(cap[ií]tulo|chapter|parte|part|acto|act|libro|book|escena|scene)\b[\s.:_-]*([ivxlcdm0-9]+)?/i;

function splitIntoChapters(lines: string[]): Array<{ chapterId: number; title: string; startIdx: number; endIdx: number }> {
  const headings: Array<{ idx: number; title: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    const isRoman = /^[IVXLCDM]{1,6}\.?\s*$/.test(t);
    const isChapter = CHAPTER_HEADING_RX.test(t) && t.length < 96;
    if (isChapter || (isRoman && i > 0)) {
      headings.push({ idx: i, title: t });
    }
  }

  if (headings.length === 0) {
    const total = lines.length;
    const targetChapters = clamp(Math.ceil(total / 24), 1, 24);
    const step = Math.ceil(total / targetChapters);
    const out: Array<{ chapterId: number; title: string; startIdx: number; endIdx: number }> = [];
    for (let c = 0; c < targetChapters; c++) {
      const startIdx = c * step;
      if (startIdx >= total) break;
      const endIdx = Math.min(total - 1, (c + 1) * step - 1);
      out.push({
        chapterId: c + 1,
        title: `Parte ${c + 1} (Líneas ${startIdx + 1}–${endIdx + 1})`,
        startIdx,
        endIdx,
      });
    }
    return out;
  }

  const chapters: Array<{ chapterId: number; title: string; startIdx: number; endIdx: number }> = [];
  const hasPrologueContent =
    headings[0].idx > 0 && lines.slice(0, headings[0].idx).some((l) => l.trim().length > 0);
  if (hasPrologueContent) {
    chapters.push({
      chapterId: 1,
      title: 'Prólogo / Apertura',
      startIdx: 0,
      endIdx: headings[0].idx - 1,
    });
  }
  for (let h = 0; h < headings.length; h++) {
    const startIdx = h === 0 && !hasPrologueContent ? 0 : headings[h].idx;
    const endIdx = h + 1 < headings.length ? headings[h + 1].idx - 1 : lines.length - 1;
    chapters.push({
      chapterId: chapters.length + 1,
      title: headings[h].title,
      startIdx,
      endIdx,
    });
  }
  return chapters;
}

const STOPWORDS_CAP = new Set([
  'El', 'La', 'Los', 'Las', 'Un', 'Una', 'Unos', 'Unas', 'De', 'Del', 'Al', 'En', 'Por', 'Para',
  'Con', 'Sin', 'Sobre', 'Entre', 'Pero', 'Porque', 'Cuando', 'Como', 'Donde', 'Mientras', 'Luego',
  'Entonces', 'Desde', 'Hasta', 'Tras', 'Ante', 'Bajo', 'Capitulo', 'Capítulo', 'Parte',
  'Chapter', 'Part', 'The', 'And', 'But', 'Then', 'When', 'Where', 'While', 'After', 'Before',
  'Yo', 'Mi', 'Mis', 'Tu', 'Su', 'Sus', 'Nos', 'Esta', 'Este', 'Esto', 'Eso', 'Esa', 'Aquel',
  'Aquella', 'Todo', 'Toda', 'Todos', 'Nada', 'Nadie', 'Algo', 'Alguien', 'Uno', 'Dos',
  'Tres', 'Hoy', 'Ayer', 'Mañana', 'Dios', 'Señor', 'Ahora', 'Aquí', 'Allí', 'No', 'Sí', 'Si',
]);

function extractCharacters(lines: string[]): BookCharacterSpec[] {
  const counts = new Map<string, { count: number; first: number; last: number; roleHint: BookCharacterSpec['role'] }>();
  const register = (name: string, lineNo: number, roleHint: BookCharacterSpec['role'] = 'supporting') => {
    const cur = counts.get(name);
    if (!cur) {
      counts.set(name, { count: 1, first: lineNo, last: lineNo, roleHint });
    } else {
      cur.count += 1;
      cur.last = Math.max(cur.last, lineNo);
    }
  };

  const fullText = lines.join('\n');
  if (/\b(yo|mi alma|me cas[eé]|mi mujer|sent[ií]|vi|escribo|I am|my soul)\b/i.test(fullText)) {
    register('Narrador', 1, 'protagonist');
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    const matches = line.matchAll(/(?<=[\s«"—–,(])([A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,18})\b/g);
    for (const m of matches) {
      const token = m[1];
      if (!STOPWORDS_CAP.has(token)) {
        register(token, lineNo, 'supporting');
      }
    }
    if (/\b(esposa|mujer|wife)\b/i.test(line)) register('Esposa / Compañera', lineNo, 'supporting');
    if (/\b(gato|perro|caballo|lobo|cuervo|cat|dog|wolf)\b/i.test(line)) {
      const mCreature = line.match(/\b(gato|perro|caballo|lobo|cuervo|cat|dog|wolf)\b/i);
      if (mCreature) {
        register(mCreature[1].charAt(0).toUpperCase() + mCreature[1].slice(1).toLowerCase(), lineNo, 'creature');
      }
    }
    if (/\b(multitud|vecinos|polic[ií]a|agentes|crowd|officers|villagers)\b/i.test(line)) {
      register('Multitud / Testigos', lineNo, 'crowd');
    }
  }

  const sorted = Array.from(counts.entries())
    .filter(([, meta]) => meta.count >= 2 || meta.roleHint === 'protagonist')
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 12);

  if (sorted.length === 0) {
    sorted.push(['Narrador', { count: 1, first: 1, last: lines.length, roleHint: 'protagonist' }]);
  }

  return sorted.map(([name, meta], idx) => {
    const voiceRegister: BookCharacterSpec['voiceRegister'] =
      name === 'Narrador'
        ? 'Narrador'
        : /esposa|mujer|dama|lady/i.test(name)
        ? 'Esposa'
        : /multitud|testigos|agentes/i.test(name)
        ? 'Multitud'
        : idx % 2 === 1
        ? 'Tabernero'
        : 'Narrador';

    return {
      id: `char_${idx + 1}_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      name,
      role: idx === 0 ? 'protagonist' : meta.roleHint,
      appearances: meta.count,
      firstLine: meta.first,
      lastLine: meta.last,
      wardrobe: {
        statement:
          meta.roleHint === 'creature'
            ? `Silueta y anatomía inferidas según mención textual de «${name}».`
            : `Indumentaria de época inferida del contexto narrativo (sin contradecir rasgos explícitos).`,
        certainty: 'inferred',
        sourceLines: [meta.first, meta.last],
      },
      emotionalArc: ['tension', 'desconfianza', 'miedo'],
      voiceRegister,
    };
  });
}

const SHOT_ROTATION: CinemaShotType[] = ['PG', 'PE', 'PM', 'PP', 'OTS', 'contrapicado', 'picado', 'PPP'];

/**
 * Analyzes ANY complete literary work (without summarizing or truncating) into a full
 * LiteraryProductionPackage covering 100% of narrative lines, characters, environments, props,
 * and DirectedBeats with adaptive unhurried duration scaled to the book's actual length.
 */
export function analyzeLiteraryBook(
  rawText: string,
  options: AdaptiveBookFactoryOptions = {}
): LiteraryProductionPackage {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const rawLines = normalized.split('\n');
  const nonEmptyTrimmed = rawLines.map((l) => l.trimEnd());
  const totalLines = Math.max(1, nonEmptyTrimmed.length);

  const firstNonEmpty = nonEmptyTrimmed.find((l) => l.trim().length > 0)?.trim() ?? 'Obra Literaria Sin Título';
  const title = options.title?.trim() || firstNonEmpty.slice(0, 80);
  const author = options.author?.trim() || 'Autor por confirmar';
  const language = detectLanguage(normalized);
  const wps = clamp(options.wordsPerSecond ?? 2.25, 1.4, 3.4);

  const chapters = splitIntoChapters(nonEmptyTrimmed);
  const characters = extractCharacters(nonEmptyTrimmed);
  const locationsMap = new Map<string, BookLocationSpec>();
  const propsMap = new Map<string, BookPropSpec>();
  const scenes: BookSceneUnit[] = [];
  const beats: DirectedBeat[] = [];
  const indeterminableNotes: string[] = [];

  let cursorT = 0;
  let sceneCounter = 0;
  const coveredLineSet = new Set<number>();

  for (const ch of chapters) {
    const chapterLines = nonEmptyTrimmed.slice(ch.startIdx, ch.endIdx + 1);
    const maxLinesPerScene = 7;
    let localStart = 0;
    while (localStart < chapterLines.length) {
      const localEnd = Math.min(chapterLines.length - 1, localStart + maxLinesPerScene - 1);
      const absStartLine = ch.startIdx + localStart + 1;
      const absEndLine = ch.startIdx + localEnd + 1;
      for (let ln = absStartLine; ln <= absEndLine; ln++) coveredLineSet.add(ln);

      const sliceText = chapterLines.slice(localStart, localEnd + 1).join(' ').replace(/\s+/g, ' ').trim();
      const spokenText = sliceText || ch.title;
      const words = countWords(spokenText);
      const paceMultiplier = options.audienceMode === 'infantil' ? 1.12 : options.audienceMode === 'juvenil' ? 1.04 : 1.0;
      const estimatedSpeechDur = estimateNarrationDurationSec(
        { id: `bs_${sceneCounter + 1}`, speaker: 'Narrador', spokenText },
        { minShotSec: 5.5, leadInSec: 0.2, tailBufferSec: 1.4 }
      );
      const dur = Math.max(
        5.5,
        Number((Math.max(estimatedSpeechDur, words / wps + 1.4) * paceMultiplier).toFixed(2))
      );
      const tStart = Number(cursorT.toFixed(2));
      const tEnd = Number((cursorT + dur).toFixed(2));
      cursorT = tEnd;

      const env = classifyEnvironment(spokenText);
      const locId = env.archetype;
      let loc = locationsMap.get(locId);
      if (!loc) {
        loc = {
          id: locId,
          name: env.label,
          archetype: env.archetype,
          setId: env.setId,
          keywords: [],
          lightingMood: env.lightingMood,
          weather: env.weather,
          chapterIds: [ch.chapterId],
          elements: [
            {
              statement: env.matchedExplicit
                ? `Escenario deducido directamente por léxico ambiental explícito («${env.label}»).`
                : `Escenario interior inferido ante ausencia de marcador espacial explícito en líneas ${absStartLine}–${absEndLine}.`,
              certainty: env.matchedExplicit ? 'explicit' : 'inferred',
              sourceLines: [absStartLine, absEndLine],
            },
          ],
        };
        locationsMap.set(locId, loc);
        if (!env.matchedExplicit) {
          indeterminableNotes.push(
            `Líneas ${absStartLine}–${absEndLine} (${ch.title}): localización exacta no declarada; se asigna ${env.label} coherente.`
          );
        }
      } else if (!loc.chapterIds.includes(ch.chapterId)) {
        loc.chapterIds.push(ch.chapterId);
      }

      const propsPresent: string[] = [];
      for (const kp of KNOWN_PROPS) {
        if (kp.rx.test(spokenText)) {
          propsPresent.push(kp.id);
          if (!propsMap.has(kp.id)) {
            propsMap.set(kp.id, {
              id: kp.id,
              name: kp.name,
              category: kp.category,
              firstLine: absStartLine,
              continuityRule: `Preservar estado y ubicación de ${kp.name} desde línea ${absStartLine}.`,
            });
          }
        }
      }

      const dialogues = extractDialogues(chapterLines.slice(localStart, localEnd + 1), absStartLine);
      const emo = inferEmotion(spokenText);
      const charsPresent = characters
        .filter((c) => c.firstLine <= absEndLine && c.lastLine >= absStartLine)
        .slice(0, 4)
        .map((c) => c.name);
      if (charsPresent.length === 0 && characters[0]) charsPresent.push(characters[0].name);

      const shotSize = SHOT_ROTATION[sceneCounter % SHOT_ROTATION.length];
      const sceneId = `bs_${String(sceneCounter + 1).padStart(3, '0')}`;
      const facts: AnalyzedFact[] = [
        {
          statement: `Pasaje íntegro preservado sin resumen (${words} palabras, ${dialogues.length} intervenciones directas).`,
          certainty: 'explicit',
          sourceLines: [absStartLine, absEndLine],
        },
        {
          statement: env.matchedExplicit
            ? `Atmósfera visual: ${env.label} (${env.lightingMood}).`
            : `Atmósfera visual traducida coherentemente (${env.label}).`,
          certainty: env.matchedExplicit ? 'timeline_deduced' : 'visual_translation',
          sourceLines: [absStartLine, absEndLine],
        },
      ];

      const sceneUnit: BookSceneUnit = {
        sceneIndex: sceneCounter,
        chapterId: ch.chapterId,
        chapterTitle: ch.title,
        title: `${ch.title} · Escena ${sceneCounter + 1}`,
        lineRange: [absStartLine, absEndLine],
        wordCount: words,
        estimatedDurationSec: dur,
        tStart,
        tEnd,
        locationId: locId,
        archetype: env.archetype,
        setId: env.setId,
        lightingMood: env.lightingMood,
        weather: env.weather,
        shotSize,
        speaker: dialogues[0]?.speaker || characters[0]?.name || 'Narrador',
        spokenText,
        sourceExcerpt: spokenText.slice(0, 180) + (spokenText.length > 180 ? '…' : ''),
        charactersPresent: charsPresent,
        propsPresent,
        dialogues,
        dramaticIntensity: emo.intensity,
        facts,
      };
      scenes.push(sceneUnit);

      const angle = (sceneCounter * 0.72) % (Math.PI * 2);
      const dist = shotSize === 'PG' ? 6.2 : shotSize === 'PE' ? 4.8 : shotSize === 'PM' ? 3.5 : 2.3;
      const height = shotSize === 'picado' ? 3.5 : shotSize === 'contrapicado' ? 0.95 : 1.75;
      const camPos: [number, number, number] = [Math.sin(angle) * dist, height, Math.cos(angle) * dist];
      const camEndPos: [number, number, number] = [
        Math.sin(angle + 0.24) * (dist * 0.88),
        height + (shotSize === 'picado' ? -0.25 : 0.12),
        Math.cos(angle + 0.24) * (dist * 0.88),
      ];
      const fovStart = shotSize === 'PG' ? 46 : shotSize === 'PP' || shotSize === 'PPP' ? 28 : 36;
      const photoProfile: PhotographyProfileId =
        emo.emotion === 'miedo' || emo.emotion === 'ira'
          ? 'horror'
          : env.weather === 'mist' || env.weather === 'clear_night'
          ? 'exterior'
          : dialogues.length > 0
          ? 'conversacion'
          : 'suspense';

      beats.push({
        id: sceneId,
        parentShotId: sceneId,
        tStart,
        tEnd,
        setId: env.setId,
        camera: {
          shotType: shotSize,
          movement: sceneCounter % 3 === 0 ? 'dolly_in' : sceneCounter % 3 === 1 ? 'arc' : 'tracking',
          subject: 'narrator',
          secondarySubject: charsPresent.length > 1 ? 'wife' : null,
          axisSide: 1,
          lensMm: shotSize === 'PPP' || shotSize === 'PP' ? 50 : shotSize === 'PG' ? 28 : 35,
          fovStart,
          fovEnd: fovStart - 2,
          ease: 'power2.inOut',
          durationSec: dur,
          intensity: 0.65,
          focusSubject: 'narrator',
          rollRad: emo.emotion === 'miedo' ? 0.035 : 0,
          explicitPos: camPos,
          explicitEndPos: camEndPos,
          explicitTarget: [0, 1.38, 0],
          explicitEndTarget: [0.15, 1.4, -0.1],
        },
        actors: {
          narrator: {
            emotion: emo.emotion,
            emotionIntensity: emo.intensity,
            roleInBeat: 'speaker',
            lookAt: charsPresent.length > 1 ? 'wife' : [0, 1.5, 2],
            gestureKind: emo.intensity > 0.8 ? 'recoil' : 'conversational',
            speechActive: true,
          },
        },
        scene: {
          beatTitle: sceneUnit.title,
          axisLineDeg: 18,
          activeSpeaker: 'narrator',
          activeListener: charsPresent.length > 1 ? 'wife' : null,
          spokenLine: spokenText,
          emotionNote: `${env.label} (lín. ${absStartLine}–${absEndLine})`,
        },
        photography: {
          profile: photoProfile,
          lightingMood: env.lightingMood,
          cutMotivation: `Transición orgánica por avance narrativo hacia línea ${absStartLine}.`,
          transitionType: sceneCounter === 0 ? 'fundido_negro' : 'corte_directo',
          dofEnabled: shotSize === 'PP' || shotSize === 'PPP',
          aperture: shotSize === 'PP' || shotSize === 'PPP' ? 0.00018 : 0.00009,
          maxblur: 0.008,
          keyMultiplier: emo.emotion === 'miedo' ? 0.92 : 1.05,
          rimMultiplier: 1.1,
          fillMultiplier: 1.0,
          fogMultiplier: env.weather === 'mist' ? 1.35 : 1.0,
          colorTempShift: env.lightingMood === 'warm_hearth' ? 0.18 : -0.12,
          contrastBoost: 1.08,
          saturation: 0.95,
          vignette: 0.24,
        },
      });

      sceneCounter++;
      localStart = localEnd + 1;
    }
  }

  const totalWords = countWords(normalized);
  const estimatedTotalDurationSec = Number(cursorT.toFixed(2));
  const coveredLines = coveredLineSet.size;
  const coveragePercent = Number(((coveredLines / totalLines) * 100).toFixed(1));

  if (characters.some((c) => c.wardrobe.certainty === 'inferred')) {
    indeterminableNotes.push(
      'Indumentaria exacta, paleta cromática y rasgos fisonómicos no declarados explícitamente se traducen mediante inferencia de época.'
    );
  }
  if (indeterminableNotes.length === 0) {
    indeterminableNotes.push(
      'Dimensiones arquitectónicas precisas y acústica fuera de campo se deducen proporcionalmente sin contradecir el texto.'
    );
  }

  return {
    bookId: `book_${Date.now().toString(36)}`,
    title,
    author,
    language,
    totalLines,
    totalWords,
    estimatedTotalDurationSec,
    estimatedMinutes: Number((estimatedTotalDurationSec / 60).toFixed(1)),
    chapterCount: chapters.length,
    sceneCount: scenes.length,
    coveredLines,
    coveragePercent,
    characters,
    locations: Array.from(locationsMap.values()),
    props: Array.from(propsMap.values()),
    scenes,
    beats,
    indeterminableNotes,
  };
}
