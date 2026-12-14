import { Page } from '../../../shared/search/page';
import { Entry } from './entry';

export interface LibraryGroup {
  entry: Entry;
  entryMatches: boolean;
  addOnCount: number;
  addOns: Entry[] | null;
}

export type LibraryPage = Page<LibraryGroup>;
