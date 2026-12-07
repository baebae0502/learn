import { sql as initial } from './001-initial';
import { sql as organize } from './002-organize';
import { sql as anchorsTranslation } from './003-anchors-translation';
import { sql as imagesText } from './004-images-text';
import { sql as tutor } from './005-tutor';
import { sql as subtitles } from './006-subtitles';
import { sql as audioTime } from './007-audio-time';
import { sql as tutorMaterials } from './008-tutor-materials';
import { sql as annotations } from './009-annotations';

export interface Migration {
  version: number;
  name: string;
  sql: string;
  /** Runs with foreign keys off, checked before commit (see migrate.ts). */
  foreignKeysOff?: true;
}

export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: 'initial', sql: initial },
  { version: 2, name: 'organize', sql: organize },
  { version: 3, name: 'anchors-translation', sql: anchorsTranslation },
  { version: 4, name: 'images-text', sql: imagesText, foreignKeysOff: true },
  { version: 5, name: 'tutor', sql: tutor, foreignKeysOff: true },
  { version: 6, name: 'subtitles', sql: subtitles },
  { version: 7, name: 'audio-time', sql: audioTime, foreignKeysOff: true },
  { version: 8, name: 'tutor-materials', sql: tutorMaterials },
  { version: 9, name: 'annotations', sql: annotations },
];
export const LATEST_SCHEMA_VERSION = MIGRATIONS.at(-1)!.version;
