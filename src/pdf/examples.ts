// Ready-made certificates: layout, wording, placeholders and places for logos and signatures. All wording is original.
import { addItem, defaultDesign, fillSlot, moveLayer, pageSize, patchLayer, placeholderName, SAMPLE_LINES, tokenKey, type Art, type ArtKind, type Design, type Field, type Page, type TemplateId } from '../core/design'
import { applyTemplate, TEMPLATES, type Category } from './templates'

interface Example {
  label: string
  for: Category[]
  template: TemplateId
  portrait?: boolean
  /** Blanks to fill in, with made-up values that only the small picture shows. */
  blanks: Record<string, string>
  event: string
  build: (b: Builder) => void
}

type TextOptions = Partial<Pick<Field, 'x' | 'width' | 'align' | 'font' | 'color' | 'wrap' | 'rule' | 'minSize' | 'byRole'>>

/** Adds items from the back to the front, in the colors of the template. */
class Builder {
  design: Design
  look
  width: number
  height: number
  /** The text column. */
  x: number
  w: number
  constructor(template: TemplateId, page: Page) {
    const { width, height } = pageSize(page)
    this.design = { ...applyTemplate({ ...defaultDesign(), page }, template), fields: [] }
    this.look = TEMPLATES[template]
    const { left = 90, right = 90, align } = this.look
    const s = align === 'left' ? 1 : width / 841.89
    this.width = width
    this.height = height
    this.x = left * s
    this.w = width - (left + right) * s
  }
  text(id: string, text: string, y: number, size: number, o: TextOptions = {}, kind: Field['kind'] = 'text') {
    const { look } = this
    this.design = addItem(this.design, {
      id, kind, text, y, size, byRole: {}, x: this.x, width: this.w, minSize: Math.min(size, size > 24 ? 16 : 8), font: look.fonts.body, color: look.body,
      align: look.align ?? 'center', rule: false, stacked: false, wrap: 0, ...o,
    })
  }
  title(text: string, y: number, size: number, o: TextOptions = {}) {
    this.text('title', text, y, size, { font: this.look.fonts.heading, color: this.look.heading, ...o })
  }
  name(y: number, size: number, o: TextOptions = {}) {
    this.text('name', '', y, size, { font: this.look.fonts.name, color: this.look.heading === '#ffffff' ? this.look.strong : this.look.heading, ...o }, 'name')
  }
  strong(id: string, text: string, y: number, size: number, o: TextOptions = {}) {
    this.text(id, text, y, size, { font: this.look.fonts.strong, color: this.look.strong, ...o })
  }
  art(kind: ArtKind, x: number, y: number, w: number, o: Partial<Art> = {}) {
    this.design = addItem(this.design, { id: `${kind}-${this.design.art.length}`, kind, x, y, w, color: this.look.accent, ...o })
  }
  slot(id: string, name: string, x: number, y: number, w: number, h: number) {
    this.design = addItem(this.design, { id, kind: 'slot', x, y, w, h, color: this.look.accent }, name)
  }
  logo(y: number, count = 1, at?: number) {
    const w = 64
    const total = count * w + (count - 1) * 14
    const x = at ?? (this.look.align === 'left' ? this.x : (this.width - total) / 2)
    for (let i = 0; i < count; i++) this.slot(i ? `logo${i + 1}` : 'logo', i ? `Logo ${i + 1}` : 'Logo', x + i * (w + 14), y, w, 44)
  }
  /** Lines to sign on, spread over the column, each with a place for a signature picture. */
  signers(y: number, positions: string[], o: { x?: number; w?: number; line?: number } = {}) {
    const { x = this.x, w = this.w, line = Math.min(170, (this.w - 20 * (positions.length - 1)) / positions.length) } = o
    const left = this.look.align === 'left' && !o.w
    positions.forEach((position, i) => {
      const at = left ? x + i * (line + 28) : x + (w * (i + 0.5)) / positions.length - line / 2
      this.slot(`sign${i + 1}`, `Signature ${i + 1}`, at + line * 0.15, y - 50, line * 0.7, 34)
      this.text(`signer${i + 1}`, `Name of signer\n${position}`, y, 11.5, { x: at, width: line, rule: true, minSize: 7, align: 'center' })
    })
  }
}

export const EXAMPLES = {
  seminar: {
    label: 'Seminar participation', for: ['Seminars'], template: 'contour', event: 'Community Leadership Seminar', blanks: { Organizer: 'Youth Development Office', Venue: 'City Function Hall' },
    build(b) {
      b.logo(46)
      b.title('Certificate of Participation', 146, 40, { font: 'display', byRole: { speaker: 'Certificate of Appreciation', organizer: 'Certificate of Appreciation', winner: 'Certificate of Recognition' } })
      b.text('lead', 'This certificate is proudly presented to', 186, 14)
      b.name(246, 38, { font: 'display', rule: true })
      b.text('body', 'for taking an active part in {Event}, organized by {Organizer}. Your time, your questions and your ideas made it better for everyone.', 292, 14.5, {
        wrap: 3, x: b.x + 40, width: b.w - 80,
        byRole: {
          speaker: 'for generously sharing your knowledge as a speaker at {Event}, organized by {Organizer}. Your message gave everyone something to take home and use.',
          organizer: 'for the planning, hard work and long hours that made {Event}, organized by {Organizer}, possible.',
          winner: 'for an outstanding performance at {Event}, organized by {Organizer}.',
        },
      })
      b.text('given', 'Given on {Date} at {Venue}', 384, 13)
      b.signers(500, ['Program Chair', 'Executive Director'], { x: b.x + 40, w: b.w - 80 })
    },
  },
  speaker: {
    label: 'Speaker appreciation', for: ['Seminars'], template: 'common', event: 'Teachers and Technology Forum', blanks: { Topic: 'Teaching Well with Fewer Resources', Venue: 'Provincial Library' },
    build(b) {
      b.logo(66)
      b.title('Certificate of Appreciation', 162, 31, { font: 'wide' })
      b.text('lead', 'With sincere thanks to', 200, 14)
      b.name(250, 36, { font: 'wide', color: '#b5612a' })
      b.text('body', 'for sharing your time and expertise as our resource speaker on', 292, 14)
      b.strong('topic', '“{Topic}”', 326, 20, { wrap: 2 })
      b.text('given', 'at {Event}, held on {Date} at {Venue}.', 376, 13, { wrap: 2 })
      b.signers(500, ['Forum Chair', 'Head of Office'])
    },
  },
  training: {
    label: 'Training completion', for: ['Seminars', 'Tech'], template: 'band', event: 'Safety Officer Training', blanks: { Hours: '40', Venue: 'Regional Training Center' },
    build(b) {
      b.logo(48)
      b.art('badge', 640, 44, 122, { color: '#22594f' })
      b.text('hours', '{Hours}', 112, 44, { x: 660, width: 82, align: 'center', font: 'wide', color: '#ffffff' })
      b.text('hourslabel', 'training hours', 130, 9.5, { x: 660, width: 82, align: 'center', color: '#ffffff' })
      b.title('Certificate of Completion', 168, 36, { font: 'wide', width: 540 })
      b.text('lead', 'This certifies that', 212, 14)
      b.name(264, 38, { rule: true })
      b.text('body', 'has completed {Hours} hours of instruction in {Event} and has met every requirement for attendance, exercises and assessment.', 314, 15, { wrap: 3, width: 560 })
      b.text('given', 'Issued on {Date} at {Venue}', 392, 13)
      b.signers(500, ['Lead Trainer', 'Training Director'])
      b.text('serial', 'Certificate no. {Number}', 508, 10.5, { x: 590, width: 192, align: 'right' })
    },
  },
  attendance: {
    label: 'Certificate of attendance', for: ['Seminars', 'School'], template: 'waves', event: 'Coastal Clean-up Orientation', blanks: { Venue: 'Municipal Gymnasium', Organizer: 'Environment Office' },
    build(b) {
      b.logo(72, 2)
      b.title('Certificate of Attendance', 176, 38, { font: 'wide' })
      b.text('lead', 'This is to certify that', 214, 14)
      b.name(266, 38, { rule: true })
      b.text('body', 'attended {Event} on {Date} at {Venue}, conducted by {Organizer}.', 312, 15, { wrap: 2, x: b.x + 60, width: b.w - 120 })
      b.text('given', 'Issued upon request for whatever legal purpose it may serve.', 376, 12)
      b.signers(476, ['Authorized Signatory'])
    },
  },
  filipino: {
    label: 'Katibayan (Filipino)', for: ['Seminars', 'Culture', 'School'], template: 'banig', event: 'Palihan sa Malikhaing Pagsulat', blanks: { Venue: 'Bulwagang Bayan' },
    build(b) {
      b.logo(58, 2)
      b.title('Katibayan ng Pakikilahok', 158, 38, { font: 'display', byRole: { speaker: 'Katibayan ng Pasasalamat', organizer: 'Katibayan ng Pasasalamat', winner: 'Katibayan ng Pagkilala' } })
      b.text('lead', 'Ang katibayang ito ay ipinagkakaloob kay', 196, 14)
      b.name(254, 40, { font: 'display', rule: true })
      b.text('body', 'sa kanyang aktibong pakikilahok sa {Event} na ginanap noong {Date} sa {Venue}.', 302, 15, {
        wrap: 3, x: b.x + 50, width: b.w - 100,
        byRole: {
          speaker: 'sa kanyang bukas-palad na pagbabahagi ng kaalaman bilang tagapagsalita sa {Event} na ginanap noong {Date} sa {Venue}.',
          organizer: 'sa kanyang sipag at malasakit sa pagsasaayos ng {Event} na ginanap noong {Date} sa {Venue}.',
          winner: 'sa kanyang natatanging husay sa {Event} na ginanap noong {Date} sa {Venue}.',
        },
      })
      b.signers(486, ['Tagapangulo', 'Punong-abala'], { x: b.x + 40, w: b.w - 80 })
    },
  },
  thanks: {
    label: 'Organizing team thank-you', for: ['Seminars'], template: 'headline', event: 'Regional Youth Summit', blanks: { Position: 'Logistics Lead' },
    build(b) {
      b.title('Thank you.', 158, 74, { font: 'wide' })
      b.name(226, 32, { font: 'wide', color: b.look.accent })
      b.strong('position', '{Position}', 254, 16)
      b.text('body', 'You said yes early, stayed late, and solved problems most people never saw. {Event} happened because you were part of the team behind it.', 306, 17, { wrap: 4, width: 520 })
      b.text('given', '{Date}', 404, 13)
      b.logo(330, 1, 718)
      b.signers(492, ['Overall Chair', 'Adviser'])
    },
  },
  honors: {
    label: 'Academic honors', for: ['School'], template: 'honor', event: 'Recognition Day', blanks: { Award: 'With High Honors', Section: 'Grade 10, Sampaguita', 'School year': '2025 to 2026' },
    build(b) {
      b.logo(44)
      b.title('Academic Excellence Award', 146, 38, { font: 'display' })
      b.text('lead', 'is hereby given to', 182, 14)
      b.name(244, 54, { font: 'script' })
      b.text('section', '{Section}', 272, 13)
      b.strong('award', '{Award}', 322, 28, { font: 'display', color: '#9a6b16' })
      b.text('body', 'for outstanding academic performance throughout School Year {School year}, and for the discipline and curiosity behind every grade.', 358, 14, { wrap: 2, x: b.x + 70, width: b.w - 140 })
      b.text('given', 'Awarded on {Date}', 414, 12)
      b.signers(502, ['Class Adviser', 'School Principal'], { x: b.x + 30, w: b.w - 60 })
    },
  },
  contest: {
    label: 'Contest winner', for: ['School'], template: 'pencils', event: 'Division Quiz Bee', blanks: { Place: 'First Place', Category: 'Science, Senior High School', School: 'Mabini National High School' },
    build(b) {
      b.art('trophy', b.x, 58, 62)
      b.strong('place', '{Place}', 176, 50, { font: 'wide', color: b.look.accent })
      b.title('Certificate of Recognition', 214, 21)
      b.text('lead', 'proudly awarded to', 246, 13)
      b.name(292, 34, { rule: true })
      b.text('school', '{School}', 328, 14)
      b.text('body', 'for winning in {Category} at the {Event}, held on {Date}.', 366, 14.5, { wrap: 2 })
      b.signers(500, ['Contest Chair', 'School Head'])
    },
  },
  star: {
    label: 'Star of the class', for: ['School', 'Culture'], template: 'fiesta', portrait: true, event: 'Class Recognition', blanks: { Award: 'Most Helpful Classmate', Section: 'Grade 3, Rosal' },
    build(b) {
      b.art('star', b.width / 2 - 62, 168, 124, { color: '#f0b429' })
      b.title('Star of the Class', 352, 40, { font: 'wide', width: b.w })
      b.text('lead', 'This award shines on', 388, 14)
      b.name(448, 36, { font: 'wide', color: '#1f5f8b' })
      b.text('section', '{Section}', 474, 13)
      b.art('banner', b.width / 2 - 170, 502, 340, { color: '#a3262f' })
      b.text('award', '{Award}', 540, 17, { x: b.width / 2 - 120, width: 240, align: 'center', font: 'sansBold', color: '#ffffff' })
      b.text('body', 'Keep being kind, keep asking questions, and keep making our classroom a happier place.', 624, 14.5, { wrap: 3, x: b.x + 20, width: b.w - 40 })
      b.text('given', '{Date}', 684, 12)
      b.signers(766, ['Class Adviser'])
    },
  },
  graduation: {
    label: 'Graduation', for: ['School', 'Formal'], template: 'guilloche', event: 'Commencement Exercises', blanks: { School: 'San Isidro Integrated School', Program: 'Senior High School, Academic Track' },
    build(b) {
      b.logo(62)
      b.strong('school', '{School}', 134, 17, { font: 'roman' })
      b.title('Certificate of Graduation', 180, 34, { font: 'roman' })
      b.text('lead', 'Know all by these presents that', 212, 13)
      b.name(278, 58, { font: 'script' })
      b.text('body', 'has satisfactorily completed the requirements prescribed for {Program}, and is therefore awarded this certificate with all the honors and privileges that belong to it.', 322, 14, { wrap: 3, x: b.x + 50, width: b.w - 100 })
      b.text('given', 'Given on {Date}', 396, 13)
      b.art('seal', b.width / 2 - 38, 424, 76)
      b.signers(494, ['School Principal', 'Schools Division Superintendent'], { line: 180, x: b.x - 10, w: b.w + 20 })
    },
  },
  champion: {
    label: 'Sports champion', for: ['Sports'], template: 'court', event: 'Inter-Barangay Basketball League', blanks: { Place: 'Champion', Team: 'Barangay San Roque Eagles' },
    build(b) {
      b.art('medal', b.width / 2 - 30, 46, 60)
      b.title('{Place}', 200, 60, { font: 'wide' })
      b.art('stars', b.width / 2 - 62, 214, 124)
      b.text('lead', 'awarded to', 270, 14)
      b.name(318, 38, { font: 'wide', color: b.look.accent })
      b.strong('team', '{Team}', 348, 17, { color: b.look.heading })
      b.text('body', 'for skill, teamwork and sportsmanship at the {Event}, {Date}.', 390, 14.5, { wrap: 2, x: b.x + 40, width: b.w - 80 })
      b.signers(502, ['Tournament Director', 'Sports Coordinator'], { x: b.x + 30, w: b.w - 60 })
    },
  },
  race: {
    label: 'Race finisher', for: ['Sports'], template: 'finish', event: 'Takbo Para sa Kalikasan', blanks: { Distance: '10 km', Time: '58:42', Rank: '27th' },
    build(b) {
      b.title('FINISHER', 144, 74, { font: 'wide' })
      b.strong('event2', '{Event}', 178, 18)
      b.text('lead', 'This runner crossed the finish line:', 226, 14)
      b.name(278, 38, { font: 'wide', rule: true })
      ;['Distance', 'Time', 'Rank'].forEach((label, i) => {
        const x = b.x + i * 178
        b.art('box', x, 318, 164, { h: 76, color: '#f1f1ee' })
        b.text(`${label.toLowerCase()}label`, label, 340, 11, { x: x + 14, width: 136 })
        b.strong(label.toLowerCase(), `{${label}}`, 376, 28, { x: x + 14, width: 136, font: 'wide' })
      })
      b.text('given', '{Date}', 430, 13)
      b.signers(512, ['Race Director'])
      b.slot('logo', 'Logo', b.x + 220, 466, 64, 44)
    },
  },
  hackathon: {
    label: 'Hackathon award', for: ['Tech'], template: 'circuit', event: 'Build for the Barangay Hackathon', blanks: { Award: 'Best Working Prototype', Project: 'FloodWatch', Team: 'Team Bayanihan' },
    build(b) {
      b.art('laptop', b.x, 72, 74)
      b.title('{Award}', 184, 36, { font: 'wide', wrap: 2 })
      b.text('lead', 'goes to', 242, 14)
      b.name(292, 36, { font: 'wide', color: '#ffffff' })
      b.strong('team', '{Team}', 320, 17)
      b.text('body', 'for building {Project} at the {Event}. You found a real problem, shipped something that works, and showed it live.', 362, 14.5, { wrap: 3 })
      b.text('given', '{Date}', 438, 12.5)
      b.signers(516, ['Head Judge', 'Lead Organizer'])
    },
  },
  volunteer: {
    label: 'Volunteer service', for: ['Culture', 'Seminars'], template: 'leaves', event: 'Community Pantry Weekend', blanks: { Hours: '24', Organizer: 'Samahang Kabataan' },
    build(b) {
      b.art('heart', b.width / 2 - 17, 66, 34)
      b.title('Certificate of Service', 148, 40, { font: 'display' })
      b.text('lead', 'With gratitude to', 184, 14)
      b.name(250, 58, { font: 'script' })
      b.art('flourish', b.width / 2 - 95, 268, 190)
      b.text('body', 'for giving {Hours} hours of volunteer service to {Event}. Meals were packed, families were met with a smile, and a neighborhood was stronger for it.', 332, 14.5, { wrap: 3, x: b.x + 60, width: b.w - 120 })
      b.text('given', '{Organizer}, {Date}', 414, 13)
      b.signers(504, ['Volunteer Coordinator'])
    },
  },
  distinction: {
    label: 'Award of distinction', for: ['Formal'], template: 'night', event: 'Annual Awards Night', blanks: { Award: 'Outstanding Public Servant' },
    build(b) {
      b.art('laurel', b.width / 2 - 44, 56, 88)
      b.art('star', b.width / 2 - 14, 78, 28)
      b.title('Award of Distinction', 182, 40, { font: 'roman' })
      b.text('lead', 'presented with the highest regard to', 216, 13.5)
      b.name(286, 64, { font: 'script' })
      b.art('flourish', b.width / 2 - 110, 304, 220)
      b.strong('award', '{Award}', 372, 21, { font: 'roman' })
      b.text('given', '{Event}, {Date}', 402, 13.5)
      b.signers(500, ['Board Chair', 'President'], { x: b.x + 40, w: b.w - 80 })
    },
  },
  internship: {
    label: 'Internship completion', for: ['Tech', 'Formal'], template: 'ribbons', portrait: true, event: 'Internship Program', blanks: { School: 'State Polytechnic College', Hours: '486', Department: 'Information Systems Department', Venue: 'Quezon City' },
    build(b) {
      b.logo(150)
      b.title('Certificate of Completion', 262, 36, { font: 'display', width: b.w })
      b.text('lead', 'This is to certify that', 306, 14)
      b.name(362, 34, { font: 'display', rule: true })
      b.text('school', 'of {School}', 396, 14)
      b.text('body', 'has completed {Hours} hours of on-the-job training with the {Department} under our {Event}. The work given was finished with care, on time, and with a willingness to learn that we were glad to have on the team.', 442, 14.5, { wrap: 7 })
      b.text('given', 'Given on {Date} at {Venue}', 596, 13)
      b.signers(696, ['Training Supervisor', 'Human Resources'])
    },
  },
} satisfies Record<string, Example>

export type ExampleId = keyof typeof EXAMPLES
export const EXAMPLE_IDS = Object.keys(EXAMPLES) as ExampleId[]

/** Replaces the certificate with a ready-made one. What the user already typed or added for the same purpose carries over. */
export function applyExample(design: Design, id: ExampleId): Design {
  const { template, build, blanks, portrait = false } = EXAMPLES[id] as Example
  const page = { paper: design.page.paper, landscape: !portrait }
  const b = new Builder(template, page)
  build(b)
  let next = b.design
  // The event title and date are typed once and used inside the wording, so their own boxes start hidden.
  for (const kind of ['event', 'date'] as const) {
    const old = design.fields.find((f) => f.kind === kind)!
    next = moveLayer(patchLayer(addItem(next, { ...defaultDesign().fields.find((f) => f.kind === kind)!, x: b.x, width: b.w, color: b.look.strong, font: b.look.fonts.strong, align: b.look.align ?? 'center', text: old.text, byRole: old.byRole }), kind, { hidden: true }), kind, 0)
  }
  const known = design.placeholders
  const added = Object.keys(blanks).filter((name) => !known.some((p) => tokenKey(p.name) === tokenKey(name)))
  next = {
    ...next,
    numbering: design.numbering,
    placeholders: [...known, ...added.map((name) => ({ name: placeholderName(name, []), value: '' }))],
    fields: next.fields.map((f) => {
      const typed = design.fields.find((x) => x.id === f.id && /^signer\d$/.test(f.id))
      return typed && !typed.text.split('\n').some((l) => SAMPLE_LINES.includes(l.trim())) ? { ...f, text: typed.text } : f
    }),
  }
  for (const s of design.signatures) next = next.art.some((a) => a.id === s.id) ? fillSlot(next, s.id, s) : addItem(next, s)
  return next
}

/** The ready-made certificate filled in with made-up details, for its small picture. */
export function exampleSample(paper: Page['paper'], id: ExampleId): Design {
  const { event, blanks } = EXAMPLES[id] as Example
  const design = applyExample({ ...defaultDesign(), page: { paper, landscape: true } }, id)
  return {
    ...design,
    fields: design.fields.map((f) => (f.kind === 'event' ? { ...f, text: event } : f.kind === 'date' ? { ...f, text: 'March 25, 2026' } : f)),
    placeholders: design.placeholders.map((p) => ({ ...p, value: blanks[p.name] ?? '' })),
    numbering: { prefix: 'TRN-', digits: 4, next: 1 },
  }
}
