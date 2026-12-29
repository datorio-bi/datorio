export type Period = 'HOURLY' | 'DAILY' | 'WEEKDAYS' | 'WEEKLY' | 'MONTHLY' | 'CRON'

export const PERIODS: Period[] = ['HOURLY', 'DAILY', 'WEEKDAYS', 'WEEKLY', 'MONTHLY', 'CRON']
/** Day of a month: a number or the last day, as the scheduler writes it */
export const LAST_DAY = 'L'

export interface SimpleSchedule {
  period: Period
  /** HH:MM; only the minutes count for HOURLY */
  time: string
  /** 1 = Monday ... 7 = Sunday */
  weekDays: number[]
  monthDay: string
  cron: string
}

const NAMES = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
const pad = (n: number | string) => String(n).padStart(2, '0')

function parseWeekDays(field: string): number[] | null {
  const day = (text: string) => {
    const named = NAMES.indexOf(text.toUpperCase())
    if (named >= 0) return named + 1
    return /^[0-7]$/.test(text) ? Number(text) || 7 : null
  }
  const days = new Set<number>()
  for (const part of field.split(',')) {
    const [from, to] = part.split('-').map(day)
    if (from === null || from === undefined || to === null) return null
    for (let d = from; d <= (to ?? from); d++) days.add(d)
  }
  return days.size ? [...days].sort() : null
}

export function toCron(s: SimpleSchedule): string {
  const [hour, minute] = s.time.split(':').map(Number)
  switch (s.period) {
    case 'HOURLY': return `${minute || 0} * * * *`
    case 'DAILY': return `${minute} ${hour} * * *`
    case 'WEEKDAYS': return `${minute} ${hour} * * 1-5`
    case 'WEEKLY': return `${minute} ${hour} * * ${s.weekDays.join(',')}`
    case 'MONTHLY': return `${minute} ${hour} ${s.monthDay} * *`
    default: return s.cron.trim()
  }
}

/** Schedules the form cannot show in words are edited as a cron expression */
export function fromCron(cron: string): SimpleSchedule {
  const result: SimpleSchedule = { period: 'CRON', time: '09:00', weekDays: [1], monthDay: '1', cron }
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) return result
  const [minute, hour, day, month, week] = parts
  if (month !== '*' || !/^[0-5]?\d$/.test(minute)) return result
  const everyDay = day === '*' || day === '?'
  const everyWeekDay = week === '*' || week === '?'
  if (hour === '*') return everyDay && everyWeekDay ? { ...result, period: 'HOURLY', time: `00:${pad(minute)}` } : result
  if (!/^([01]?\d|2[0-3])$/.test(hour)) return result
  const time = `${pad(hour)}:${pad(minute)}`
  if (everyDay && everyWeekDay) return { ...result, period: 'DAILY', time }
  if (everyWeekDay) return /^([1-9]|[12]\d|3[01]|L)$/.test(day) ? { ...result, period: 'MONTHLY', time, monthDay: day } : result
  if (!everyDay) return result
  const weekDays = parseWeekDays(week)
  if (!weekDays) return result
  return weekDays.join() === '1,2,3,4,5' ? { ...result, period: 'WEEKDAYS', time, weekDays } : { ...result, period: 'WEEKLY', time, weekDays }
}

/** Short names of the week days, Monday first */
export function weekDayNames(language: string): string[] {
  const format = new Intl.DateTimeFormat(language, { weekday: 'short', timeZone: 'UTC' })
  // 1 January 2024 was a Monday
  return NAMES.map((_, i) => format.format(new Date(Date.UTC(2024, 0, 1 + i))))
}
