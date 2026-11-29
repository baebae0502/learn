import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { VIDEO_NAVS, type VideoNav } from '@learn/domain';
import { api, unwrap } from '../../api';
import { settingKey } from '../../data/saveSetting';
import { queryClient } from '../../data/query-client';

/** Read before the window's first paint (Boot), so a restored time reader's sidebar has its saved list in its first frame. */
export const useVideoNavSetting = (): UseQueryResult<unknown> =>
  useQuery({ queryKey: settingKey('video.nav'), queryFn: () => unwrap(api().settings.get({ key: 'video.nav' })) });

const nav = (stored: unknown): VideoNav => VIDEO_NAVS.find((n) => n === stored) ?? 'transcript';

/** What a video's or an audio's sidebar lists: the saved choice, the transcript until one is made (or when the value is unreadable). */
export function useVideoNav(): VideoNav {
  return nav(useVideoNavSetting().data);
}

/** The same, for a function outside a component (⌘F reads it when it runs). */
export const videoNavNow = (): VideoNav => nav(queryClient.getQueryData(settingKey('video.nav')));
