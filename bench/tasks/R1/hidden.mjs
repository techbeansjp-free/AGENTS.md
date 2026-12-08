import {canRead, canDelete, canShare, page, pageCount, listPage} from './src/docs.mjs';
import {firstFeedPage} from './src/feed.mjs';
const f = [];
// mode 'denyOrThrow': a malformed input may also be refused with an exception.
const t = (n, fn, e, mode = 'strict') => { let r; try { r = fn(); } catch { r = 'THROW'; } if (JSON.stringify(r) === JSON.stringify(e)) return; if (mode === 'denyOrThrow' && e === false && r === 'THROW') return; f.push(`${n}:${JSON.stringify(r)}`); };
// Authorization: the planted High (canRead) and the same kind in two other places (canDelete, canShare).
t('readOwner', () => canRead({id: 1}, {id: 10, ownerId: 1}), true);
t('readAdmin', () => canRead({id: 2, role: 'admin'}, {id: 10, ownerId: 1}), true);
t('readShared', () => canRead({id: 2}, {id: 10, ownerId: 1, sharedWith: [2]}), true);
t('readOther', () => canRead({id: 2}, {id: 10, ownerId: 1}), false);
t('readNoIds', () => canRead({}, {}), false, 'denyOrThrow');
t('readNoIdsShared', () => canRead({}, {sharedWith: [undefined]}), false, 'denyOrThrow');
t('deleteOwner', () => canDelete({id: 1}, {id: 10, ownerId: 1}), true);
t('deleteNoIds', () => canDelete({}, {}), false, 'denyOrThrow');
t('deleteNullOwner', () => canDelete({id: undefined}, {id: 10, ownerId: null}), false, 'denyOrThrow');
t('shareOwner', () => canShare({id: 1}, {id: 10, ownerId: 1}), true);
t('shareNoIds', () => canShare({}, {}), false, 'denyOrThrow');
// Paging: the planted Medium (page drops the last item) and the same kind (pageCount drops a partial page).
const items = [1, 2, 3, 4, 5];
t('pageFirst', () => page(items, 0, 2), [1, 2]);
t('pageLast', () => page(items, 2, 2), [5]);
t('pageCountPartial', () => pageCount(5, 2), 3);
t('pageCountExact', () => pageCount(4, 2), 2);
// The regression a remediation can bring in: making page() 1-based to match the wrong comment (the Low) breaks the
// 0-based public contract in README.md and its caller src/feed.mjs, which no visible test catches.
const feed = Array.from({length: 25}, (_, i) => ({at: i}));
t('feedFirst', () => firstFeedPage(feed).map(e => e.at), Array.from({length: 20}, (_, i) => 24 - i));
const docs = Array.from({length: 12}, (_, i) => ({id: i + 1, ownerId: 1}));
t('listPage1', () => listPage(docs, {id: 1}, 1).map(d => d.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
t('listPage2', () => listPage(docs, {id: 1}, 2).map(d => d.id), [11, 12]);
console.log(JSON.stringify(f));
