# Calculated fields

A calculated field is a new column of a widget made by a formula: a share, a margin, a difference with the previous row, a
label for a range of values. The query stays as it is. Charts, tables, KPI cards, exports, scheduled emails, embedded pages
and alerts use such a column in the same way as a column of the query.

## Add a field

1. Open a report in the designer and select a widget that has a query.
2. In the **Calculated fields** section of its settings press **Add field**.
3. Type a name and a formula. The editor completes the names of columns, filters and functions, underlines a mistake and
   shows the result on the first 1000 rows of the query while you type. The tabs on the right list the columns and the
   functions; a click inserts the name, and with a part of the formula selected a function is put around it.
4. Save the field and choose it where the settings of the widget ask for a column.

To change a formula, press the field in the same section. In a table the formula is also the first setting of its column in
the **Columns** section.

A field can use other fields of the same widget. When a field is renamed, the formulas and the settings that use it follow.
**From another widget** copies the fields of another widget of the report.

![The formula editor](images/formula-editor.png)

## Formulas

| What | How to write it |
|---|---|
| Column or another field | `[sales]`, `[Order date]`; a `]` in the name is doubled: `[a]]b]` |
| Value of a report filter | `:date_from` |
| Number, text | `1.5`, `'text'` or `"text"`; a quote inside is doubled |
| Arithmetic | `+` `-` `*` `/` `%` (remainder) `^` (power), brackets |
| Join texts | `[city] & ', ' & [street]` |
| Comparison | `=` `!=` `<>` `<` `<=` `>` `>=`, `BETWEEN 1 AND 10`, `IN ('a', 'b')`, `IN (:filter)`, `IS NULL`, `IS NOT NULL` |
| Conditions | `AND`, `OR`, `NOT`, `CASE WHEN ... THEN ... ELSE ... END`, `IF(condition, value, else)` |
| Total of a group | `SUM([sales] BY [region])`, several columns after `BY` are separated by commas |

Names of functions and words such as `AND` can be written in any case; names of columns are written as in the query.

Examples:

```text
([sales] - [cost]) / [sales] * 100
[sales] / SUM([sales] BY [region])
[sales] - PREVIOUS([sales] BY [product])
IF([days] <= 7, 'week', [days] <= 30, 'month', 'later')
FORMAT_DATE([date], 'GG"W"WW')
IF([date] BETWEEN :date_from AND :date_to, [sales], 0)
```

The example report **Calculated fields** ([`examples/reports/calculated-fields.json`](../examples/reports/calculated-fields.json), see
[Load the examples](../README.md#load-the-examples)) uses such formulas in two tables and a chart:

![The example report: revenue by week with its moving average, months with a running total and a target, products with shares and places](images/calculated-fields.png)

Rules of the calculation:

- Arithmetic is exact, without the errors of floating point numbers.
- An operation with an empty value gives an empty value; use `COALESCE([plan], 0)` where a zero is meant.
- A text in arithmetic, a value that is not a date and a division by zero give an empty value, and the editor shows how many
  such values there are. A mistake in the formula is shown as an error of the widget, so that a missing column is not
  overlooked.
- A day added to a date or taken from it is a number: `[date] + 7`; the difference of two dates is in days.
- Weeks are ISO weeks: they start on Monday, and `ISO_YEAR` is the year a week belongs to.
- `PREVIOUS`, `RUNNING_SUM` and the other functions over rows follow the order of the query, so give the query an `ORDER BY`.
- Totals such as `SUM([sales])` are taken over the rows that the widget received. When the row limit of the widget cuts the
  result, they do not include the rows that were dropped.

A table has the total **By formula** for these columns: the formula is applied to the totals of the columns, so a margin is
the margin of the whole table and not a sum of percents. The designer chooses it for shares and ratios by itself.

The fields are calculated after the query and its transformation script. A chart series with its own query does not have them.
A widget can have up to 50 fields, a formula up to 5000 characters.

## Functions

### Conditions

| Function | What it gives | Example |
|---|---|---|
| `IF(condition, value, else)` | One value when the condition is true, another when it is not. There may be several conditions in a row | `IF([sales] > 1000, 'high', 'low')` |
| `COALESCE(value, value, ...)` | The first of the values that is not empty | `COALESCE([plan], 0)` |
| `NULLIF(value, value)` | Empty when the two values are equal, otherwise the first one | `NULLIF([cost], 0)` |
| `ISNULL(value)` | Is the value empty | `ISNULL([plan])` |

### Numbers

| Function | What it gives | Example |
|---|---|---|
| `ROUND(number, digits = 0)` | Rounds to the given number of decimals | `ROUND([sales] / [orders], 2)` |
| `CEIL(number)` | Rounds up to a whole number | `CEIL([hours] / 8)` |
| `FLOOR(number)` | Rounds down to a whole number | `FLOOR([minutes] / 60)` |
| `ABS(number)` | The number without its sign | `ABS([fact] - [plan])` |
| `SIGN(number)` | 1, 0 or -1 by the sign of the number | `SIGN([change])` |
| `MOD(number, divisor)` | The remainder of a division | `MOD([number], 2)` |
| `POWER(number, power)` | Raises to a power | `POWER([rate], 12)` |
| `SQRT(number)` | Square root | `SQRT([area])` |
| `EXP(number)` | The number e raised to a power | `EXP([x])` |
| `LN(number)` | Natural logarithm | `LN([x])` |
| `LOG(number, base = 10)` | Logarithm, to the base 10 unless another is given | `LOG([x], 10)` |
| `GREATEST(value, value, ...)` | The largest of the values in the row | `GREATEST([fact] - [plan], 0)` |
| `LEAST(value, value, ...)` | The smallest of the values in the row | `LEAST([share], 1)` |

### Text

| Function | What it gives | Example |
|---|---|---|
| `CONCAT(text, text, ...)` | Joins texts into one | `CONCAT([city], ', ', [street])` |
| `UPPER(text)` | Capital letters | `UPPER([code])` |
| `LOWER(text)` | Small letters | `LOWER([email])` |
| `TRIM(text)` | Removes spaces at the beginning and at the end | `TRIM([name])` |
| `LEFT(text, length)` | The first characters of a text | `LEFT([code], 2)` |
| `RIGHT(text, length)` | The last characters of a text | `RIGHT([code], 4)` |
| `SUBSTRING(text, start, length)` | A part of a text from the given character | `SUBSTRING([code], 3, 2)` |
| `LENGTH(text)` | The number of characters | `LENGTH([comment])` |
| `REPLACE(text, from, to)` | Replaces one piece of a text with another | `REPLACE([phone], '-', '')` |
| `SPLIT_PART(text, separator, number)` | Splits a text by a separator and takes the part with the given number | `SPLIT_PART([path], '/', 1)` |
| `CONTAINS(text, part)` | Does the text contain the piece | `CONTAINS([name], 'pro')` |
| `STARTS_WITH(text, part)` | Does the text begin with the piece | `STARTS_WITH([code], 'A')` |
| `ENDS_WITH(text, part)` | Does the text end with the piece | `ENDS_WITH([file], '.csv')` |
| `TEXT(value)` | Turns a value into a text | `TEXT([year])` |
| `NUMBER(text)` | Turns a text into a number, also with spaces and a decimal comma | `NUMBER('1 234,5')` |

### Dates

| Function | What it gives | Example |
|---|---|---|
| `TODAY()` | Today's date | `DATE_DIFF('day', [created], TODAY())` |
| `NOW()` | The current date and time | `DATE_DIFF('hour', [created], NOW())` |
| `DATE(value)` | The date from a text or from a date with time | `DATE('2026-12-31')` |
| `YEAR(date)` | Year | `YEAR([date])` |
| `QUARTER(date)` | Quarter, 1 to 4 | `QUARTER([date])` |
| `MONTH(date)` | Month, 1 to 12 | `MONTH([date])` |
| `WEEK(date)` | ISO week number, weeks start on Monday | `WEEK([date])` |
| `ISO_YEAR(date)` | The year the ISO week belongs to | `ISO_YEAR([date])` |
| `DAY(date)` | Day of the month | `DAY([date])` |
| `WEEKDAY(date)` | Day of the week: 1 is Monday, 7 is Sunday | `IF(WEEKDAY([date]) >= 6, 'weekend', 'workday')` |
| `HOUR(date)` | Hour, 0 to 23 | `HOUR([time])` |
| `DATE_TRUNC(unit, date)` | The start of the year, quarter, month, week, day or hour | `DATE_TRUNC('month', [date])` |
| `DATE_ADD(unit, number, date)` | Moves a date by the given number of days, months or other units | `DATE_ADD('month', -1, [date])` |
| `DATE_DIFF(unit, from, to)` | How many days, months or other units are between two dates | `DATE_DIFF('day', [ordered], [delivered])` |
| `FORMAT_DATE(date, format)` | A date as a text: yyyy, MM, dd, HH, mm; GG and WW are the ISO year and week | `FORMAT_DATE([date], 'GG"W"WW')` |

### Totals over all rows or groups

| Function | What it gives | Example |
|---|---|---|
| `SUM(number)` | The sum over all rows, or over a group with BY | `[sales] / SUM([sales] BY [region])` |
| `AVG(number)` | The average over all rows or over a group | `[sales] - AVG([sales])` |
| `MIN(value)` | The smallest value over all rows or over a group | `MIN([price] BY [product])` |
| `MAX(value)` | The largest value over all rows or over a group | `[sales] = MAX([sales])` |
| `COUNT(value)` | How many values are not empty; COUNT(*) counts the rows | `COUNT([order] BY [client])` |
| `COUNT_DISTINCT(value)` | How many different values there are | `COUNT_DISTINCT([client])` |
| `MEDIAN(number)` | The middle value: half of the rows are below it | `MEDIAN([price])` |

### Neighbouring rows and order

| Function | What it gives | Example |
|---|---|---|
| `ROW_NUMBER()` | The number of the row in the table or in its group | `ROW_NUMBER(BY [region])` |
| `RANK(number)` | The place by size, the largest is 1 | `RANK([sales] BY [region])` |
| `RUNNING_SUM(number)` | The sum from the first row to this one | `RUNNING_SUM([sales] BY [year])` |
| `MOVING_AVG(number, rows)` | The average of the given number of last rows | `MOVING_AVG([sales], 7)` |
| `PREVIOUS(value, rows = 1)` | The value of the previous row | `[sales] - PREVIOUS([sales])` |
| `NEXT(value, rows = 1)` | The value of the next row | `NEXT([date] BY [client])` |
| `FIRST(value)` | The value of the first row | `[sales] / FIRST([sales])` |
| `LAST(value)` | The value of the last row | `[price] / LAST([price])` |

Units of `DATE_TRUNC`, `DATE_ADD` and `DATE_DIFF`: `year`, `quarter`, `month`, `week`, `day`, `hour`, `minute`. `DATE_DIFF` counts
the starts of the unit between two moments, as SQL does: from December 31 to January 1 is one year.

Names from other tools work too: `IFNULL` (`COALESCE`), `CEILING`, `POW`, `LEN`, `SUBSTR` and `MID`, `LAG` (`PREVIOUS`), `LEAD` (`NEXT`),
`AVERAGE`, `VALUE` (`NUMBER`), `ISBLANK` (`ISNULL`).

## API

The fields are kept in the settings of the widget: `chartConfig.calculatedFields`, a list of `{"name": ..., "formula": ...}`.

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/calculated-fields/evaluate` | Calculate fields for the given rows, with the errors and their places in the formula |
| `GET` | `/api/calculated-fields/functions` | The functions with their signatures and examples |
