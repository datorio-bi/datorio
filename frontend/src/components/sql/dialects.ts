import { PostgreSQL, SQLDialect, StandardSQL } from '@codemirror/lang-sql'
import type { Completion } from '@codemirror/autocomplete'

const ClickHouse = SQLDialect.define({
  keywords: 'add all alter and anti any array as asc asof attach between both by case cast collate column create cross cube '
    + 'database databases deduplicate default delete desc describe detach distinct drop else end engine escape except exists '
    + 'explain fill final first following for format from full function global grant group grouping having if ilike in index '
    + 'inner insert intersect interval into is join key last lateral left like limit local materialized modify not null nulls '
    + 'offset on optimize or order outer over partition populate preceding prewhere primary qualify range recursive replace '
    + 'right rollup row rows sample select semi sets settings show step system table temporary then ties to top totals '
    + 'trailing truncate ttl type unbounded union update use using values view when where window with true false',
  types: 'array bool boolean date date32 datetime datetime64 decimal decimal32 decimal64 decimal128 enum enum8 enum16 '
    + 'fixedstring float32 float64 int8 int16 int32 int64 int128 int256 ipv4 ipv6 json lowcardinality map nullable string '
    + 'tuple uint8 uint16 uint32 uint64 uint128 uint256 uuid',
  backslashEscapes: true,
  slashComments: true,
  identifierQuotes: '`"',
  operatorChars: '*+-%<>!=&|^/~?:',
})

export function sqlDialect(type?: string): SQLDialect {
  if (type === 'CLICKHOUSE') return ClickHouse
  if (type === 'POSTGRESQL') return PostgreSQL
  return StandardSQL
}

const COMMON = 'count sum avg min max coalesce nullif round floor abs lower upper trim length substring concat '
  + 'row_number rank dense_rank first_value last_value greatest least'
const CLICKHOUSE = 'countIf sumIf avgIf minIf maxIf uniq uniqExact uniqIf uniqExactIf argMin argMax any anyLast median quantile '
  + 'groupArray groupUniqArray arrayJoin arrayMap arrayFilter arrayExists arraySort arrayStringConcat has hasAny empty notEmpty '
  + 'if multiIf ifNull isNull isNotNull toDate toDateTime toDateTime64 toMonday toStartOfMonth toStartOfQuarter toStartOfYear '
  + 'toStartOfDay toStartOfHour toStartOfInterval toISOWeek toISOYear toYear toMonth toDayOfWeek toHour toYYYYMM toYYYYMMDD '
  + 'formatDateTime dateDiff addDays addMonths subtractDays subtractMonths today yesterday now toString toInt32 toInt64 toUInt64 '
  + 'toFloat64 toDecimal64 toDateOrNull toInt64OrNull toFloat64OrNull parseDateTimeBestEffort position positionCaseInsensitive '
  + 'replaceAll replaceRegexpAll extract match startsWith endsWith splitByChar splitByString leftPad rightPad JSONExtractString '
  + 'JSONExtractInt JSONExtractFloat dictGet dictGetOrDefault lagInFrame leadInFrame transform cityHash64 formatReadableSize '
  + 'numbers runningDifference'
const POSTGRESQL = 'date_trunc extract to_char to_date to_timestamp now current_date current_timestamp age make_date '
  + 'generate_series string_agg array_agg json_agg jsonb_agg jsonb_build_object unnest array_length split_part '
  + 'regexp_replace regexp_matches strpos starts_with replace left right lpad rpad initcap md5 random ceil power sqrt '
  + 'percentile_cont percentile_disc stddev lag lead ntile bool_and bool_or'

export function functionCompletions(type?: string): Completion[] {
  const own = type === 'CLICKHOUSE' ? CLICKHOUSE : type === 'POSTGRESQL' ? POSTGRESQL : ''
  return `${COMMON} ${own}`.trim().split(/\s+/).map(name => ({ label: name, type: 'function', boost: -1 }))
}
