import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Platform } from '../../games/models/platform';
import { Entry, SaveEntryRequest } from '../models/entry';
import { EntrySearchCriteria } from '../models/entry-search-criteria';
import { EntryPage } from '../models/entry-page';
import { LibraryPage } from '../models/library-page';

@Injectable({ providedIn: 'root' })
export class EntryService {
  private readonly http = inject(HttpClient);
  private readonly url = '/api/entries';

  search(criteria: EntrySearchCriteria): Observable<EntryPage> {
    return this.http.post<EntryPage>(`${this.url}/search`, criteria);
  }

  getLibraryPlatforms(username: string): Observable<Platform[]> {
    return this.http.get<Platform[]>(`${this.url}/library/platforms`, { params: { username } });
  }

  searchLibrary(criteria: EntrySearchCriteria): Observable<LibraryPage> {
    return this.http.post<LibraryPage>(`${this.url}/library/search`, criteria);
  }

  getAddOns(parentId: number, criteria: EntrySearchCriteria): Observable<Entry[]> {
    return this.http.post<Entry[]>(`${this.url}/library/${parentId}/add-ons`, criteria);
  }

  findById(id: number): Observable<Entry> {
    return this.http.get<Entry>(`${this.url}/${id}`);
  }

  create(request: SaveEntryRequest): Observable<Entry> {
    return this.http.post<Entry>(this.url, request);
  }

  update(id: number, request: SaveEntryRequest): Observable<Entry> {
    return this.http.put<Entry>(`${this.url}/${id}`, request);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.url}/${id}`);
  }
}
