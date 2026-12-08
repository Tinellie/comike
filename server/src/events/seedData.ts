import { buildEventRecord, formatEditionCode } from './id.js'
import type { EventDraft, SeasonCode } from './id.js'

const SEASON_LABELS: Record<SeasonCode, string> = {
  wi: 'Winter',
  sp: 'Spring',
  su: 'Summer',
  au: 'Autumn',
}

function comiket(edition: number, startDate: string, endDate: string, catalogPrefix?: string, hasData = false): EventDraft {
  return {
    seriesCode: 'c',
    editionCode: formatEditionCode({ kind: 'number', value: edition }),
    name: `コミックマーケット${edition}`,
    shortName: `C${edition}`,
    startDate,
    endDate,
    venueId: 'big-sight',
    catalogPrefix: catalogPrefix ?? null,
    hasData,
  }
}

function sunshineCreation(year: number, season: SeasonCode, date: string): EventDraft {
  const label = SEASON_LABELS[season]
  return {
    seriesCode: 'sc',
    editionCode: formatEditionCode({ kind: 'season', year, season }),
    name: `サンシャインクリエイション ${year} ${label}`,
    shortName: `SC ${year} ${label}`,
    startDate: date,
    endDate: date,
    venueId: 'sunshine-city',
  }
}

function comic1(edition: number, date: string): EventDraft {
  return {
    seriesCode: 'c1',
    editionCode: formatEditionCode({ kind: 'number', value: edition }),
    name: `COMIC1☆${edition}`,
    shortName: `COMIC1☆${edition}`,
    startDate: date,
    endDate: date,
    venueId: 'big-sight',
  }
}

function comitia(edition: number, date: string): EventDraft {
  return {
    seriesCode: 'cmt',
    editionCode: formatEditionCode({ kind: 'number', value: edition }),
    name: `COMITIA${edition}`,
    shortName: `COMITIA${edition}`,
    startDate: date,
    endDate: date,
    venueId: 'big-sight',
  }
}

export const RECENT_EVENT_DRAFTS: readonly EventDraft[] = [
  // Comic Market (2021-12 ~ 2026-12; C109 is included as the active catalog event with prefix 240)
  comiket(99, '2021-12-30', '2021-12-31'),
  comiket(100, '2022-08-13', '2022-08-14'),
  comiket(101, '2022-12-30', '2022-12-31'),
  comiket(102, '2023-08-12', '2023-08-13'),
  comiket(103, '2023-12-30', '2023-12-31'),
  comiket(104, '2024-08-11', '2024-08-12'),
  comiket(105, '2024-12-29', '2024-12-30'),
  comiket(106, '2025-08-16', '2025-08-17'),
  comiket(107, '2025-12-30', '2025-12-31'),
  comiket(108, '2026-08-15', '2026-08-16'),
  comiket(109, '2026-12-29', '2026-12-31', '240', true),

  // Sunshine Creation (2022 ~ 2026)
  sunshineCreation(2022, 'wi', '2022-01-16'),
  sunshineCreation(2022, 'sp', '2022-03-06'),
  sunshineCreation(2022, 'su', '2022-06-12'),
  sunshineCreation(2022, 'au', '2022-09-25'),
  sunshineCreation(2023, 'sp', '2023-03-05'),
  sunshineCreation(2023, 'su', '2023-06-18'),
  sunshineCreation(2023, 'au', '2023-11-05'),
  sunshineCreation(2024, 'sp', '2024-03-03'),
  sunshineCreation(2024, 'su', '2024-06-30'),
  sunshineCreation(2024, 'au', '2024-09-23'),
  sunshineCreation(2025, 'wi', '2025-02-23'),
  sunshineCreation(2025, 'su', '2025-06-29'),
  sunshineCreation(2025, 'au', '2025-11-02'),
  sunshineCreation(2026, 'sp', '2026-03-08'),
  sunshineCreation(2026, 'su', '2026-07-05'),
  sunshineCreation(2026, 'au', '2026-09-27'),

  // COMIC1 (2022 ~ 2026)
  comic1(20, '2022-05-08'),
  comic1(21, '2022-10-23'),
  comic1(22, '2023-05-07'),
  comic1(23, '2023-10-01'),
  comic1(24, '2024-04-28'),
  comic1(25, '2024-10-13'),
  comic1(26, '2025-04-27'),
  comic1(27, '2025-10-13'),
  comic1(28, '2026-04-29'),
  comic1(29, '2026-10-18'),

  // COMITIA Tokyo (2022 ~ 2026)
  comitia(139, '2022-02-20'),
  comitia(140, '2022-05-05'),
  comitia(141, '2022-09-04'),
  comitia(142, '2022-11-27'),
  comitia(143, '2023-02-19'),
  comitia(144, '2023-05-05'),
  comitia(145, '2023-09-03'),
  comitia(146, '2023-12-03'),
  comitia(147, '2024-02-25'),
  comitia(148, '2024-05-26'),
  comitia(149, '2024-08-18'),
  comitia(150, '2024-11-17'),
  comitia(151, '2025-02-16'),
  comitia(152, '2025-06-01'),
  comitia(153, '2025-09-07'),
  comitia(154, '2025-11-24'),
  comitia(155, '2026-02-22'),
  comitia(156, '2026-06-07'),
  comitia(157, '2026-08-23'),
]

export const RECENT_EVENTS = RECENT_EVENT_DRAFTS.map(buildEventRecord)
