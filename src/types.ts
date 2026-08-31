// Types for the CQC Syndication API responses.
// See https://api-portal.service.cqc.org.uk/api-details#api=syndication

/**
 * Response envelope from GET /changes/{organisationType}
 *
 * changes[] is an array of location/provider IDs, not full records.
 * Full records must be fetched separately via GET /locations/{id}.
 */
export interface CqcChangesResponse {
  total?: number;
  page?: number;
  totalPages?: number;
  perPage?: number;
  changes?: string[];   // e.g. ["1-10005776421", "1-10006700008", ...]
  nextPageUri?: string;
  previousPageUri?: string;
  firstPageUri?: string;
  lastPageUri?: string;
  uri?: string;
}

/** A full location record returned by GET /locations/{id}. */
export interface CqcLocation {
  locationId?: string;
  providerId?: string;
  organisationType?: string;
  type?: string;
  name?: string;
  registrationStatus?: string;
  registrationDate?: string;
  region?: string;
  postalCode?: string;
  postalAddressLine1?: string;
  postalAddressTownCity?: string;
  postalAddressCounty?: string;
  numberOfBeds?: number;
  careHome?: string;
  lastInspection?: { date?: string } | null;
  lastReport?: { publicationDate?: string } | null;
  relationships?: Array<{
    relatedLocationId?: string;
    relatedLocationName?: string;
    type?: string;
    reason?: string;
  }>;
  regulatedActivities?: Array<{ name?: string; code?: string }>;
  [key: string]: unknown;
}

/**
 * Enriched change record: location ID + full details fetched separately.
 */
export interface EnrichedChange {
  locationId: string;
  details?: CqcLocation | null;
  /** Inferred change type based on relationships and registration date. */
  changeType: 'new' | 'updated' | 'deleted' | 'unchanged';
}

export type LoadState = 'idle' | 'loading' | 'done' | 'error';

export interface FetchProgress {
  phase: 'ids' | 'details';
  page: number;
  fetched: number;
  total?: number;
  status: string;
}