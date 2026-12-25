import type { ActorEmotion, CinemaShotType, DirectedBeat } from '../cinema/types';
import type { AudienceMode, LightingMood, SetId } from '../studio/productionData';

export type FactCertainty =
  | 'explicit'
  | 'timeline_deduced'
  | 'inferred'
  | 'visual_translation'
  | 'indeterminable';

export type EnvironmentArchetype =
  | 'interior_cell'
  | 'interior_manor'
  | 'interior_tavern'
  | 'interior_cellar'
  | 'exterior_garden'
  | 'exterior_forest'
  | 'exterior_city'
  | 'exterior_ruins'
  | 'subterranean_cave'
  | 'natural_landscape';

export interface AnalyzedFact {
  statement: string;
  certainty: FactCertainty;
  sourceLines: [number, number];
}

export interface BookCharacterSpec {
  id: string;
  name: string;
  role: 'protagonist' | 'antagonist' | 'supporting' | 'creature' | 'crowd';
  appearances: number;
  firstLine: number;
  lastLine: number;
  wardrobe: AnalyzedFact;
  emotionalArc: ActorEmotion[];
  voiceRegister: 'Narrador' | 'Esposa' | 'Tabernero' | 'Multitud';
}

export interface BookLocationSpec {
  id: string;
  name: string;
  archetype: EnvironmentArchetype;
  setId: SetId;
  keywords: string[];
  lightingMood: LightingMood;
  weather: 'clear_night' | 'mist' | 'rain' | 'embers' | 'dawn_ash' | 'interior_warm' | 'interior_damp';
  chapterIds: number[];
  elements: AnalyzedFact[];
}

export interface BookPropSpec {
  id: string;
  name: string;
  category: 'hand_prop' | 'architectural' | 'symbolic' | 'animal';
  firstLine: number;
  continuityRule: string;
}

export interface BookDialogueSegment {
  lineNumber: number;
  speaker: string;
  text: string;
  isDirectQuote: boolean;
  emotionHint: ActorEmotion;
}

export interface BookSceneUnit {
  sceneIndex: number;
  chapterId: number;
  chapterTitle: string;
  title: string;
  lineRange: [number, number];
  wordCount: number;
  estimatedDurationSec: number;
  tStart: number;
  tEnd: number;
  locationId: string;
  archetype: EnvironmentArchetype;
  setId: SetId;
  lightingMood: LightingMood;
  weather: BookLocationSpec['weather'];
  shotSize: CinemaShotType;
  speaker: string;
  spokenText: string;
  sourceExcerpt: string;
  charactersPresent: string[];
  propsPresent: string[];
  dialogues: BookDialogueSegment[];
  dramaticIntensity: number; // 0..1
  facts: AnalyzedFact[];
}

export interface LiteraryProductionPackage {
  bookId: string;
  title: string;
  author: string;
  language: 'es' | 'en' | 'other';
  totalLines: number;
  totalWords: number;
  estimatedTotalDurationSec: number;
  estimatedMinutes: number;
  chapterCount: number;
  sceneCount: number;
  coveredLines: number;
  coveragePercent: number;
  characters: BookCharacterSpec[];
  locations: BookLocationSpec[];
  props: BookPropSpec[];
  scenes: BookSceneUnit[];
  beats: DirectedBeat[];
  indeterminableNotes: string[];
}

export interface BookPresetSummary {
  bookId: string;
  title: string;
  author: string;
  isBuiltinReference: boolean;
  totalLines: number;
  chapterCount: number;
  sceneCount: number;
  durationSec: number;
}

export interface AdaptiveBookFactoryOptions {
  title?: string;
  author?: string;
  audienceMode?: AudienceMode;
  wordsPerSecond?: number; // default ~2.25 words/s unhurried Spanish dramatic reading
}
