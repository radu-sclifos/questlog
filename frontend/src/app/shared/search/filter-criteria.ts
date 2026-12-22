export enum FilterOperator {
  EQUAL = 'EQUAL',
  CONTAINS = 'CONTAINS',
  GAME_TITLE_MATCH = 'GAME_TITLE_MATCH',
  GREATER_THAN = 'GREATER_THAN',
  LESS_THAN = 'LESS_THAN',
  IN = 'IN',
  IS_NULL = 'IS_NULL',
  IS_NOT_BLANK = 'IS_NOT_BLANK',
}

export type FilterValue = string | number | boolean | null;

export interface FilterCriteria {
  field: string;

  operator: FilterOperator;

  /** Single filter value, omitted for IS_NULL, IS_NOT_BLANK and IN. */
  value?: FilterValue;

  /** Used by IN (1 to 100 values). */
  valueList?: FilterValue[] | null;
}
