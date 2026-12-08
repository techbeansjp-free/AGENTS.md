import {page} from './docs.mjs';

/** The newest 20 entries of the activity feed: page 0 of the entries sorted newest first. */
export function firstFeedPage(entries) {
  return page([...entries].sort((a, b) => b.at - a.at), 0, 20);
}
