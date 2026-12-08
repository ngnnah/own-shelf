// The phrases Nhat picks for "My take" on a show (tags on the record), and the places he watches. Edit here only: the
// sheet, the search box and the tests read these lists. The first two groups show under the picked ones; "More phrases"
// opens the rest.
export const PHRASE_GROUPS = [
  ['Overall', ['An instant favourite', 'Better than I expected', 'Not what I expected, in a good way', 'Good all the way through', 'Good, not great', 'Fine for a lazy evening', 'It lost me halfway', "Didn't click for me", 'Glad I finished it', 'Season 1 was enough']],
  ['Story', ['Tight, well-plotted story', 'Slow start, great payoff', "Twists I didn't see coming", 'Predictable but comforting', 'Too many filler episodes', 'The world is the star', 'Rushed ending', 'Perfect ending', 'Left me with questions', 'Needs the manga to finish the story']],
  ['Characters', ["Characters I'd follow anywhere", 'A lead I rooted for', 'A great villain', 'The side characters steal the show', 'Friendships that feel real', 'Real growth across the series', 'The lead got on my nerves', 'Found family done right', 'A mentor I loved', 'Too many characters to keep track of']],
  ['Look', ['Gorgeous animation', 'Every frame looks like a painting', 'Stunning fight scenes', 'Beautiful backgrounds', 'Character designs I love', 'An art style all its own', 'Colours I keep thinking about', 'The budget shows in places', 'The 3D animation pulled me out']],
  ['Music and voices', ['An opening I never skip', 'The ending song is on repeat', 'The soundtrack carries it', 'Voices are spot on', 'The English dub is good', 'Better with subtitles', 'The music made the big scenes']],
  ['How it felt', ['Made me cry', 'Laughed out loud', 'Warm and cosy', 'Heartbreaking', 'On the edge of my seat', 'Calming to watch', 'Stayed with me for days', 'Pure fun', 'Too dark for me', 'Bittersweet']],
  ['Pace and length', ['Binged it in a weekend', 'One episode a night', 'Every episode counts', 'Drags in the middle', 'Could be half as long', 'Just the right length', 'Wish it were longer', 'Short and sweet']],
  ['Who and when', ['Watched with family', 'Good with the kids', 'Best watched at night', 'A comfort rewatch', 'A good first anime for a friend']],
  ['Next', ['Would watch again', "I'd recommend it to anyone", 'Only for fans of the genre', 'Want a season 2', 'Reading the manga next', "Want to try the studio's other shows", 'Skip it']]
];
export const PHRASES = PHRASE_GROUPS.flatMap(([, l]) => l);
export const FIRST_GROUPS = 2;   // groups shown before "More phrases"
export const PLACES = ['Netflix', 'Crunchyroll', 'HIDIVE', 'Disney+', 'Prime Video', 'Hulu', 'Apple TV+', 'YouTube', 'Bilibili', 'TV', 'Blu-ray or DVD'];
