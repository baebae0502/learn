import { useQuery } from '@tanstack/react-query';
import { DEFAULT_ANNOTATION_COLOR, DEFAULT_INK_SIZE, annotationColorSchema, inkSizeSchema, type AnnotationColor, type InkSize } from '@learn/domain';
import { api, unwrap } from '../api';
import { queryClient } from '../data/query-client';
import { saveSetting, settingKey } from '../data/saveSetting';

/** What a stored value reads as: a value that is not one of the eight slots (or three sizes) reads as the default, never an error. */
export const colorOf = (stored: unknown): AnnotationColor => {
  const r = annotationColorSchema.safeParse(stored);
  return r.success ? r.data : DEFAULT_ANNOTATION_COLOR;
};
export const inkSizeOf = (stored: unknown): InkSize => {
  const r = inkSizeSchema.safeParse(stored);
  return r.success ? r.data : DEFAULT_INK_SIZE;
};

const read = (key: 'annotations.color' | 'annotations.inkSize') => ({ queryKey: settingKey(key), queryFn: () => unwrap(api().settings.get({ key })) });

/** The colour slot of the next annotation (spec 3.3): one value for PDFs, memos and cards. */
export const useDrawColor = (): AnnotationColor => colorOf(useQuery(read('annotations.color')).data);
/** The pen size of the next stroke. */
export const useInkSize = (): InkSize => inkSizeOf(useQuery(read('annotations.inkSize')).data);

/** The same, outside a component (the tools of a later task read them when they draw). */
export const drawColorNow = (): AnnotationColor => colorOf(queryClient.getQueryData(settingKey('annotations.color')));
export const inkSizeNow = (): InkSize => inkSizeOf(queryClient.getQueryData(settingKey('annotations.inkSize')));

export const setDrawColor = (color: AnnotationColor): void => saveSetting('annotations.color', color);
export const setInkSize = (size: InkSize): void => saveSetting('annotations.inkSize', size);
