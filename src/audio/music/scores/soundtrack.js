// Instrumental variations for the classic and spatial catalogues. Only the
// short melodic cells come from these public-domain editions. The new parts,
// orchestration, timing and countermelodies are written for the game.
function edition(id, composer, work) {
  return { composer, work, url: `https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=${id}` }
}

const first = edition(37, 'Erik Satie', 'Gymnopédie No. 1')
const third = edition(39, 'Erik Satie', 'Gymnopédie No. 3')
const prelude = edition(2206, 'J. S. Bach', 'Prelude in C, BWV 846')
const moon = edition(2101, 'L. van Beethoven', 'Sonata No. 14, Adagio sostenuto')
const sigh = edition(921, 'Frédéric Chopin', 'Prelude Op. 28 No. 4')
const march = edition(472, 'Frédéric Chopin', 'Prelude Op. 28 No. 20')
const childhood = edition(354, 'Robert Schumann', 'Kinderszenen Op. 15 No. 1')
const album = edition(2080, 'P. I. Tchaikovsky', 'Old French Song, Op. 39 No. 16')

const part = (instrument, velocity, form, ...phrases) => ({ instrument, velocity, form, phrases })
const cue = (title, source, ...parts) => ({ title, source, parts })

// Upper part relative to C5, lower to C4. Each line is eight bars of 3/4.
// The shared bed leaves the thirds open for the map, with a recurring A–G–F–E
// descent. Keep its melody out of the way of the first map entrance.
export const SOUNDTRACK = {
  general: cue('The Lights Stay On', third,
    part('keys', 35, 'AB-CA-BC',
      "r2. | r2. | a2. ~ | a2 r4 | g2 f4 | e2. | r2. | r2.",
      "d,2 e4 | r2. | f2. | r4 e2 | d2. | c2. | e2. | r2.",
      "r2. | a2 g4 | f2 e4 | d2. | r2. | r4 c2 | e2. | r2."),
    part('pad', 37, 'ABACBCAB',
      "<d, a'>2. ~ | <d a'>2. | <c g'>2. ~ | <c g'>2. | <f c'>2. | r2. | <a e'>2. ~ | <a e'>2.",
      "d,2. ~ | d2. | <g d'>2. | r2. | <f c'>2. ~ | <f c'>2. | <e a>2. | a2.",
      "<f, c'>2. | r2. | <c g'>2. ~ | <c g'>2. | <g' d'>2. | <f c'>2. | <e a>2. ~ | <e a>2.")),

  // A phrase from the ceiling speaker keeps losing its last beat.
  office: cue('Please Hold', first,
    part('keys', 60, 'ABAC-BCA',
      "r4 f a | g f c | b2 c4 | d2. | r2 a4 | d,2. | r2. | r2.",
      "r2 d,4 | f2 a4 | g2. | r4 f8 e d4 | c2. | d2 r4 | r4 a'2 | r2.",
      "f4 a r | r4 g f | c2. | r2. | b4 c d | a'2. ~ | a2 r4 | r2."),
    part('vibes', 43, 'AB-ACBCA',
      "d2. | r4 <e a>2 | r2. | c2 r4 | r4 <f a>2 | r2. | e2. | r2.",
      "r2. | a2. | r2. | r4 g2 | f2. | a2. | r4 e2 | r2.",
      "d4. a8 d4 | r2. | g4. d8 g4 | r2. | f4. c8 f4 | r2. | a,2. | r2.")),

  // The semitone from Chopin's fourth prelude recedes through a pipe.
  sewer: cue('Below the Waterline', sigh,
    part('bells', 60, 'A-BACCBA',
      "b,2 r4 | b'2. ~ | b2 c4 | b2. | r2. | r2. | r2 a4 | r2.",
      "r2 b4 | c2. | b2 r4 | r2. | bes2. | a2. | r2. | e2.",
      "e,2. | r2. | f4 r2 | e2. | r2. | r4 d2 | ees2. | r2."),
    part('wood', 57, 'ABCA-BCA',
      "r4 d8 r r4 | r2. | r2 g8 r | r4 c,2 | r2 f4 | r2. | e4. e8 r4 | r2.",
      "d,4 r2 | r4 a'2 | r2. | c4 r8 c r4 | r2. | r2 f,4 | r2. | a2.",
      "a4 r2 | r8 a r2 | r4 g2 | r2. | f4 r2 | r8 f r2 | r4 e2 | r2.")),

  tower: cue('Obstruction Lights', prelude,
    part('harp', 58, 'AB-CACBA',
      "c,4 e g | c2 e4 | r2. | g,4 c e | r2. | r4 d2 | a2. | r2.",
      "c,4 d a' | d f r | r2. | r4 a, d | f2 e4 | d2. | r2. | r2 e,4",
      "r2 g4 | d'2. | f4 e2 | r2. | d4 g,2 | c2. | r4 e2 | r2."),
    part('strings', 46, 'ABACB-CA',
      "r2. | <d a'>2. ~ | <d a'>2. | r2. | c2. ~ | c2. | g'2. | r2.",
      "f2. | g2. | a2. ~ | a2. | r2. | r4 c2 | b2. | r2.",
      "d,2. | r2. | g2. | r2. | c2. ~ | c2. | d2. | r2.")),

  lattice: cue('Load Bearing', march,
    part('bells', 53, 'AB-CBACB',
      "g2. | aes2. | g2 f4 | ees2. | r2. | r4 a2 | r2. | r2.",
      "a4 r2 | r4 bes2 | a4. g8 r4 | f2. | r2. | e2. | r2. | r2.",
      "c4 r2 | r2 f,4 | g2. | c,2. | r4 fis2 | g2. | r2. | a2."),
    part('harp', 51, 'ABCB-ACA',
      "d4. a8 r4 | r4 d2 | r2 g4 | r8 c, r2 | f2. | r2. | e4. b8 r4 | r2.",
      "r2 a4 | e'2. | r2. | c4 g' r | r4 a2 | r2. | r8 e r4 b4 | r2.",
      "f8 c r2 | f8 c r2 | r4 g'8 d r4 | r2. | a'8 e r2 | r4 f8 c r4 | e2. | r2.")),

  hotel: cue('A Key at Reception', first,
    part('vibes', 58, 'ABCAB-CA',
      "r4 fis a | g fis cis | b cis d | a2. | d,2. ~ | d2. | r2. | r2.",
      "r2 a4 | d2. | r4 e fis | g2. | r4 fis cis | e2 d4 | cis2. | r2.",
      "r4 d,2 | a'2. | r4 g e | c2. | r2 a4 | d2 e4 | a,2. | r2."),
    part('keys', 44, 'ABAC-CBA',
      "g4 <b d fis>2 | d,4 <a' cis fis>2 | r2. | r4 <a d>2 | g4 <a d>2 | r2. | d,4 <a' e'>2 | r2.",
      "d,2. | r4 <a' d>2 | g2. | r2. | a2. | r4 <f c'>2 | a2. | r2.",
      "r2. | r4 <d a'>2 | r2. | r4 <c e>2 | g2. | d'2. | r4 a2 | r2.")),

  // Repeated landings change the direction of the scale.
  stairwell: cue('Floor Minus One', album,
    part('wood', 66, 'ABACB-CA',
      "d,4 g a | bes c d | r2. | r4 d c | d ees c | d2. | r2. | r2.",
      "d4 c bes | a g d | r2. | r2 d4 | g4. a8 bes4 | c2 d4 | a2. | r2.",
      "r8 a g4 f | r8 g f4 e | r8 f e4 d | r2. | r2 a'4 | g2 f4 | e2. | r2."),
    part('celesta', 53, 'A-BCABBC',
      "r2. | r2. | d'4 g a | bes2. | r2. | r2 a4 | g2. | r2.",
      "d2. | r2. | r4 g2 | r2. | f2. | r2. | r4 e2 | r2.",
      "r2 d4 | r2 e4 | r2 f4 | r2 g4 | r2 a4 | r2 c4 | b2 a4 | r2.")),

  nightlot: cue('Last Car in the Rain', moon,
    part('vibes', 54, 'AB-ACBCA',
      "a,4 d f | r2. | a,4 d f | r2. | bes,4 d f | r2. | r2 e4 | r2.",
      "a2. ~ | a4. a8 a4 | r2. | r2 g4 | f2. | r4 e2 | d2. | r2.",
      "a,8 r d r f r | a2. | r2. | g8 r e r c r | f2. | r2. | e2 a,4 | r2."),
    part('strings', 51, 'A-BCABCA',
      "d,2. ~ | d2. | c2. ~ | c2. | bes2. | g'2. | a2. | r2.",
      "<d a'>2. | r2. | <c g'>2. | r2. | <bes f'>2. | r2. | <a e'>2. | r2.",
      "r2. | a2. | r2. | c2. | f2. | r4 g2 | a2. ~ | a2.")),

  showroom: cue('Display Model', prelude,
    part('keys', 55, 'ABCB-ACA',
      "c,8 e g c e4 | r4 g,8 c e4 | r2. | r2. | c,8 d a' d f4 | r4 a,8 d f4 | r2. | r2.",
      "b,8 d g d' f4 | r2. | r4 g,8 c e4 | r2. | c,4 e g | c2. | e2. | r2.",
      "c,8 e g c r4 | r2 e8 c | a4 d8 f r4 | r2. | f,8 a c e r4 | r2 d8 a | e2. | r2."),
    part('wood', 48, 'A-BCACBA',
      "r2. | r2. | c8 e r2 | r2 g4 | r2. | r2. | e8 a r2 | r2.",
      "r2 d4 | a2. | r2 g'4 | c,2. | r2 a'4 | f2. | r2 e4 | r2.",
      "c4. g8 c4 | r2. | d4. a8 d4 | r2. | e4. b8 e4 | r2. | f4 e r | r2.")),

  poolrooms: cue('Caustics', third,
    part('harp', 59, 'ABCAC-BA',
      "a4. g8 f4 | e2. | r4 d8 e f4 | r2. | e4 d c | e2. | r2. | g2 r4",
      "d,8 a' d2 | r2 c8 g | c2. | r2. | f,8 c' f2 | r2 d8 a | e2. | r2.",
      "r2 a8 e | r2 g8 d | r2 f8 c | r2 e8 b | d2. | a'2. | r2. | r2."),
    part('vibes', 47, 'AB-CCBAB',
      "r2. | a'2 g4 | f2 d4 | d2. | r2. | c2. | e2. | r2.",
      "d2. | r4 a'2 | g2. | r2. | f2. | r4 c'2 | e,2. | r2.",
      "r4 <d a'>2 | r2. | r4 <c g'>2 | r2. | r4 <f c'>2 | r2. | e2. | r2.")),

  // A slow canon moves up one shelf, then the two voices trade registers.
  babel: cue('The Missing Volume', prelude,
    part('organ', 49, 'A-BCABCA',
      "c,2 e4 | g2 c4 | e2. | r2. | r4 g,2 | c2 e4 | d2. | r2.",
      "c,2 d4 | a'2 d4 | f2. | r2. | r4 a,2 | d2 f4 | e2. | r2.",
      "e2. | d2 c4 | g2 e4 | c2. | r2. | g'2. | d'2. | r2."),
    part('harp', 50, 'ABCBA-CA',
      "r2. | r2. | c2 e4 | g2 c4 | e2. | r4 d2 | a2. | r2.",
      "r4 c8 e g4 | r4 c2 | e2. | r2. | r4 d,8 f a4 | r4 d2 | e2. | r2.",
      "r2. | r2. | c2 d4 | a'2 d4 | f2. | r4 c2 | a2. | r2.")),

  suburb: cue('A Light Upstairs', childhood,
    part('keys', 56, 'AB-CBACA',
      "b2 g'4 | fis2 e4 | d2. | r2. | b2 g'4 | e2 d4 | c2. | r2.",
      "a2 d4 | r2. | c2 b4 | a2. | r2. | g2 e'4 | d2. | r2.",
      "b,4 g'2 | r2. | fis4 e d | r2. | a4 e'2 | r2. | d2 c4 | r2."),
    part('harp', 45, 'AABC-BCB',
      "g4 <b d>2 | r2. | d4 <a' c>2 | r2. | g4 <b d>2 | r2. | e,4 a2 | r2.",
      "r2. | g8 b d2 | r2. | a8 c e2 | r2. | g,8 c d2 | e2. | r2.",
      "c4 g'8 e r4 | r2. | d4 a'8 f r4 | r2. | f4 c'8 a r4 | g2. | r2. | a2.")),

  // Two-note departure chimes, with a long unanswered final call.
  terminal: cue('Gate Without a Number', sigh,
    part('celesta', 58, 'AB-CBACA',
      "b,4. b'8 b4 | r2. | r4 c b | r2. | r4 c b | r2. | r2 a4 | r2.",
      "r4 a4. b8 | a2. | r2. | r4 a4. b8 | d2. | c2. | r2. | e,2.",
      "r2 b4 | c4. b8 r4 | r2. | r4 a2 | r2. | r4 e'2 | r2. | r2."),
    part('keys', 47, 'ACBA-BCB',
      "r2. | <g b e>2. | r2. | <g a d>2. | r2. | <f a c>2. | e2. | r2.",
      "a4 e'2 | r2. | g,4 d'2 | r2. | f,4 c'2 | r2. | e,2. | r2.",
      "r2 d4 | a2. | r2 e'4 | b2. | r2 f'4 | c2. | e2. | r2.")),

  theater: cue('Curtain Call for an Empty Hall', march,
    part('strings', 53, 'ABC-BACA',
      "<c g'>2. | <c aes'>2. | <b g'>2 f'4 | <g, ees'>2. | r2. | r2. | d'2. | r2.",
      "a2. | bes2. | a2 g4 | f2. | e2. | r2. | a,2. | r2.",
      "r4 d,2 | a'2. | g2. ~ | g2 f4 | e2. | d2. | r2 c4 | r2."),
    part('organ', 42, 'AB-CABCB',
      "c,2. | f2. | g2. | c,2. | r2. | r4 f2 | e2. | r2.",
      "d,2. | g2. | a2. | d,2. | r4 <f c'>2 | r2. | <e a>2. | r2.",
      "d4. f8 a4 | r2. | c,4. e8 g4 | r2. | f4. a8 c4 | r2. | a2. | r2.")),

  playplace: cue('One More Turn', childhood,
    part('box', 58, 'ACB-ABCA',
      "b4 g' r | fis4. e8 d4 | r2. | r2. | b4 g' r | e4. d8 c4 | r2. | r2.",
      "a4. d8 r4 | c8 b a4 r | r2. | r2. | g8 a b4 c | r8 e d2 | r2. | r2.",
      "b8 r g' r fis e | d2. | r2 b8 g' | e8 d c2 | r2. | a4 r b | c2. | r2."),
    part('wood', 51, 'A-BCBACB',
      "r2. | r2. | g8 b d4 r | a8 c e4 r | r2. | r2. | c4. g8 c4 | r2.",
      "c4 r8 g c4 | r2. | d4 r8 a d4 | r2. | r2 e8 c | f4 r2 | a,2. | r2.",
      "g8 d' g4 r | r2. | f8 c f4 r | r2. | e8 b e4 r | r2. | d4 a r | r2.")),

  // A muted pair of rail joints moves from the downbeat to the offbeat.
  train: cue('Carriage Zero', moon,
    part('keys', 57, 'ABCA-CBA',
      "a,8 d f4 r | a,8 d f4 r | r2. | a,8 d f4 r | bes,8 d f4 r | r2. | r4 e2 | r2.",
      "r4 a2 ~ | a4. a8 a4 | g2. | r2. | f2. | r4 a4. g8 | e2. | r2.",
      "r8 a, d f r4 | r2. | r8 g, c e r4 | r2. | r8 a, c f r4 | r2. | e2 a,4 | r2."),
    part('wood', 52, 'ABCBAC-A',
      "d8 a r2 | d8 a r2 | c8 g r2 | c8 g r2 | bes8 f r2 | r2. | a8 e' r2 | r2.",
      "r4 d8 a r4 | r4 d8 a r4 | r4 c8 g r4 | r2. | r4 f'8 c r4 | r4 f8 c r4 | e2. | r2.",
      "d8 r a r d4 | r2. | c8 r g r c4 | r2. | f8 r c r f4 | r2. | e4 r a, | r2.")),

  house: cue('The Room Behind the Clock', album,
    part('celesta', 54, 'A-BCACBA',
      "d,4 g2 | r4 a bes | c2 d4 | r2. | d4 c d | ees2 c4 | d2. | r2.",
      "r4 c d | ees4. d8 c4 | bes2. | a2. | r2. | g2. | r2. | r2.",
      "a,4 d2 | r4 e f | g2 a4 | r2. | r4 g a | bes2 g4 | a2. | r2."),
    part('keys', 46, 'ABCB-ACA',
      "g4 r d' | r2. | c4 r g | r2. | bes4 r g | r2. | d'4 r a | r2.",
      "d4 r a | d r a | c r g | r2. | f'4 r c | f r c | e r a, | r2.",
      "g2. | r4 d'2 | c2. | r2. | f2. | r4 c2 | a2. | r2.")),

  // A calliope waltz. The box plays back the staircase in reverse.
  funhouse: cue('The Wrong Reflection', album,
    part('box', 55, 'ABCACB-A',
      "d4 c bes | a g d | r4 d'8 c d4 | ees c d | r2. | bes4 a g | d2. | r2.",
      "a4 g f | e d a | r2. | r4 a8 d e4 | f4 g a | bes4. a8 g4 | a2. | r2.",
      "r4 d,8 g a4 | bes c d | r2. | r4 d c | d8 ees d c bes4 | a2 g4 | r2. | r2."),
    part('organ', 41, 'A-BCCABA',
      "g4 <bes d> r | d,4 <a' c> r | g4 <bes d> r | r2. | f4 <a c> r | r2. | a4 <c e> r | r2.",
      "d,4 r <f a> | a r <c e> | c, r <e g> | r2. | f4 r <a c> | r2. | e4 r a | r2.",
      "r4 c e | g2. | r4 bes, d | f2. | r4 a, c | f2. | e2. | r2.")),
}
