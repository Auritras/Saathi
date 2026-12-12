// Shared by the browser and the server: coding problems to explain out loud,
// and the HR questions every campus drive asks. No dependencies.

// ---------------------------------------------------------------- coding --
// `ideas` are groups of words; a spoken approach that hits a group shows that idea.
// Used for offline grading and for the model answer shown afterwards.
const P = (id, title, level, prompt, approach, time, space, ideas, edge) => ({ id, title, level, prompt, approach, time, space, ideas, edge });

export const CODING = [
  P('two-sum', 'Two sum', 'easy',
    'Given an array of integers and a target, return the indices of the two numbers that add up to the target. Exactly one pair exists.',
    'Walk the array once. Keep a hash map from value to index. For each number, check whether target minus that number is already in the map; if so, return both indices, otherwise store the number.',
    'O(n)', 'O(n)', [['hash', 'map', 'dictionary', 'dict', 'set'], ['target minus', 'complement', 'difference', 'target -', 'remaining']], ['negative numbers', 'the same number used twice']),
  P('palindrome', 'Valid palindrome', 'easy',
    'Check whether a string reads the same forwards and backwards, ignoring case and anything that is not a letter or digit. "A man, a plan, a canal: Panama" is a palindrome.',
    'Use two pointers, one at each end. Skip characters that are not letters or digits, compare the rest in lower case, and move the pointers inward until they meet.',
    'O(n)', 'O(1)', [['two pointer', 'two pointers', 'left and right', 'start and end', 'both ends'], ['skip', 'ignore', 'alphanumeric', 'lower case', 'lowercase']], ['empty string', 'only punctuation']),
  P('max-subarray', 'Maximum subarray sum', 'medium',
    'Given an array of integers (some negative), find the largest sum of any contiguous subarray.',
    'Kadane’s algorithm: keep a running sum; at each element take the larger of the element alone or the running sum plus the element, and track the best value seen.',
    'O(n)', 'O(1)', [['kadane', 'running sum', 'current sum', 'max ending here'], ['reset', 'start fresh', 'negative', 'drop']], ['all numbers negative', 'single element']),
  P('brackets', 'Valid brackets', 'easy',
    'Given a string of the characters ( ) { } [ ], decide whether every bracket is closed in the right order.',
    'Push each opening bracket onto a stack. For a closing bracket, the stack top must be its matching opener; pop it. At the end the stack must be empty.',
    'O(n)', 'O(n)', [['stack', 'push', 'pop'], ['match', 'matching', 'pair', 'top']], ['string starts with a closing bracket', 'leftover opening brackets']),
  P('first-unique', 'First non-repeating character', 'easy',
    'Return the index of the first character in a string that appears exactly once, or -1 if there is none.',
    'Count every character with a hash map (or an array of 26 for lowercase letters), then scan the string again and return the first index whose count is 1.',
    'O(n)', 'O(1) for a fixed alphabet', [['count', 'frequency', 'hash', 'map', 'dictionary'], ['second pass', 'scan again', 'loop again', 'two passes', 'again']], ['every character repeats', 'empty string']),
  P('merge-sorted', 'Merge two sorted arrays', 'easy',
    'Merge two sorted arrays into one sorted array.',
    'Use two pointers, one per array. Repeatedly take the smaller current element and advance that pointer; when one array runs out, append the rest of the other.',
    'O(n + m)', 'O(n + m)', [['two pointer', 'two pointers', 'pointer', 'index for each'], ['smaller', 'compare', 'minimum', 'remaining', 'leftover']], ['one array empty', 'equal elements']),
  P('binary-search', 'Search a sorted array', 'easy',
    'Given a sorted array and a target, return the index of the target or -1, faster than checking every element.',
    'Binary search: keep low and high bounds, look at the middle, and discard the half that cannot contain the target until the bounds cross.',
    'O(log n)', 'O(1)', [['binary search', 'binary'], ['middle', 'mid', 'half', 'low and high', 'divide']], ['target not present', 'single element', 'overflow when computing mid']),
  P('cycle', 'Cycle in a linked list', 'medium',
    'Decide whether a singly linked list has a cycle, using constant extra memory.',
    'Floyd’s method: move a slow pointer one step and a fast pointer two steps. If they ever meet there is a cycle; if the fast pointer reaches the end there is none.',
    'O(n)', 'O(1)', [['slow and fast', 'fast and slow', 'two pointers', 'floyd', 'tortoise', 'hare'], ['meet', 'same node', 'catch up', 'reach the end', 'null']], ['empty list', 'one node pointing to itself']),
  P('missing-number', 'Missing number', 'easy',
    'An array holds n distinct numbers from 0 to n, with one missing. Find it.',
    'The numbers 0 to n add up to n(n+1)/2; subtract the array’s sum. (XOR of all indices and values also works and avoids overflow.)',
    'O(n)', 'O(1)', [['sum', 'formula', 'n(n+1)/2', 'n into n plus 1', 'xor'], ['subtract', 'minus', 'difference', 'cancel']], ['missing number is 0', 'missing number is n']),
  P('kth-largest', 'Kth largest element', 'medium',
    'Find the kth largest element in an unsorted array.',
    'Keep a min-heap of size k: push each element and pop when the heap grows past k; the heap top is the answer. Sorting also works at O(n log n); quickselect is O(n) on average.',
    'O(n log k)', 'O(k)', [['heap', 'priority queue', 'quickselect', 'quick select'], ['size k', 'k elements', 'pop', 'smallest of', 'top']], ['k equals the array length', 'duplicate values']),
  P('anagram', 'Valid anagram', 'easy',
    'Decide whether two strings are anagrams: the same letters, each used the same number of times.',
    'If the lengths differ, they are not anagrams. Otherwise count letters of the first string up and the second string down with a map or an array of 26; every count must end at zero.',
    'O(n)', 'O(1) for a fixed alphabet', [['count', 'frequency', 'map', 'array of 26', 'hash', 'sort'], ['length', 'zero', 'compare', 'same']], ['different lengths', 'uppercase or Unicode letters']),
  P('stock', 'Best time to buy and sell once', 'easy',
    'Given daily stock prices, find the maximum profit from one buy followed by one later sell (0 if no profit is possible).',
    'Scan once, tracking the lowest price so far; at each day the best profit selling today is price minus that minimum. Keep the largest.',
    'O(n)', 'O(1)', [['minimum', 'min price', 'lowest', 'cheapest'], ['so far', 'one pass', 'single pass', 'profit', 'difference']], ['prices only fall', 'one day of prices']),
];

// One or two worked examples per problem, shown under the question and read out by
// "Hear it". `args` and `out` are checked against reference solutions in the tests.
const E = (input, output, why, say, args, out) => ({ input, output, why, say, args, out });
const EXAMPLES = {
  'two-sum': [E('nums = [2, 7, 11, 15], target = 9', '[0, 1]', 'nums[0] + nums[1] = 2 + 7 = 9.',
    'nums is 2, 7, 11, 15 and the target is 9. The answer is indices 0 and 1, because 2 plus 7 is 9.', { nums: [2, 7, 11, 15], target: 9 }, [0, 1])],
  palindrome: [E('s = "race a car"', 'false', 'Letters only: "raceacar". Backwards it is "racaecar", which differs.',
    'race a car is not a palindrome: without spaces it is r a c e a c a r, and backwards the middle letters differ.', { s: 'race a car' }, false)],
  'max-subarray': [E('nums = [-2, 1, -3, 4, -1, 2, 1, -5, 4]', '6', 'The subarray [4, -1, 2, 1] adds up to 6.',
    'For minus 2, 1, minus 3, 4, minus 1, 2, 1, minus 5, 4, the answer is 6, from the part 4, minus 1, 2, 1.', { nums: [-2, 1, -3, 4, -1, 2, 1, -5, 4] }, 6)],
  brackets: [
    E('s = "{[()]}"', 'true', 'Each bracket closes the most recent one still open.', 'Curly, square, round, then their closers in reverse order is valid.', { s: '{[()]}' }, true),
    E('s = "([)]"', 'false', 'The ] arrives while ( is still the most recent open bracket.', 'Round, square, round close, square close is not valid, because the square bracket closes while the round one is still open.', { s: '([)]' }, false),
  ],
  'first-unique': [E('s = "swiss"', '1', '"s" appears three times; "w" at index 1 is the first character that appears once.',
    'In swiss, the letter s repeats, so the answer is 1, the index of w.', { s: 'swiss' }, 1)],
  'merge-sorted': [E('a = [1, 3, 5], b = [2, 4, 6, 8]', '[1, 2, 3, 4, 5, 6, 8]', 'Take the smaller front element each time; 8 is left over at the end.',
    'Merging 1, 3, 5 with 2, 4, 6, 8 gives 1, 2, 3, 4, 5, 6, 8.', { a: [1, 3, 5], b: [2, 4, 6, 8] }, [1, 2, 3, 4, 5, 6, 8])],
  'binary-search': [E('nums = [1, 3, 5, 7, 9, 11], target = 7', '3', '7 is at index 3.',
    'In 1, 3, 5, 7, 9, 11, the target 7 is at index 3.', { nums: [1, 3, 5, 7, 9, 11], target: 7 }, 3)],
  cycle: [E('3 → 2 → 0 → -4, and -4 links back to 2', 'true', 'Following the links from -4 returns to 2, so you would loop forever.',
    'The list 3, 2, 0, minus 4, where minus 4 points back to 2, has a cycle.', { values: [3, 2, 0, -4], linkBackTo: 1 }, true)],
  'missing-number': [E('nums = [3, 0, 1]', '2', 'n = 3, so the numbers should be 0 to 3. 0 + 1 + 2 + 3 = 6, and 6 - (3 + 0 + 1) = 2.',
    'For 3, 0, 1, the numbers 0 to 3 should be there, so the missing one is 2.', { nums: [3, 0, 1] }, 2)],
  'kth-largest': [E('nums = [3, 2, 1, 5, 6, 4], k = 2', '5', 'Sorted from largest: 6, 5, 4, 3, 2, 1. The 2nd largest is 5.',
    'For 3, 2, 1, 5, 6, 4 and k equal to 2, the answer is 5, because 6 is the largest and 5 comes next.', { nums: [3, 2, 1, 5, 6, 4], k: 2 }, 5)],
  anagram: [E('s = "listen", t = "silent"', 'true', 'Both use e, i, l, n, s and t exactly once.',
    'listen and silent are anagrams: the same six letters, each used once.', { s: 'listen', t: 'silent' }, true)],
  stock: [E('prices = [7, 1, 5, 3, 6, 4]', '5', 'Buy on day 2 at 1, sell on day 5 at 6: profit 6 - 1 = 5.',
    'For prices 7, 1, 5, 3, 6, 4, buy at 1 and sell at 6 for a profit of 5.', { prices: [7, 1, 5, 3, 6, 4] }, 5)],
};
for (const p of CODING) p.examples = EXAMPLES[p.id] || [];

// ------------------------------------------------------------------- HR --
export const HR = [
  { id: 'about', q: 'Tell me about yourself.', tip: 'Present, past, future in about a minute: who you are now, one thing you built and its result, and what you want next.' },
  { id: 'hire', q: 'Why should we hire you?', tip: 'Match two or three of your strengths to what the role needs, each with proof.' },
  { id: 'strengths', q: 'What are your strengths and weaknesses?', tip: 'One strength with an example. One real weakness, and what you are doing about it.' },
  { id: 'future', q: 'Where do you see yourself in five years?', tip: 'Show growth inside the kind of role you are applying for, not a plan to leave.' },
  { id: 'relocate', q: 'Are you willing to relocate and work in shifts?', tip: 'Be honest. If yes, say it plainly; if you have a constraint, state it and what you can offer.' },
  { id: 'failure', q: 'Tell me about a time you failed.', tip: 'A real failure, what you did next, and what changed because of it.' },
  { id: 'company', q: 'Why do you want to join our company?', tip: 'Name something specific about their work, and connect it to what you have built or want to learn.' },
  { id: 'conflict', q: 'Tell me about a disagreement in a team and how you handled it.', tip: 'Situation, what you did to understand the other side, and the outcome. Stay generous to your teammate.' },
];

// ------------------------------------------------------------- outreach --
export const OUTREACH = {
  recruiter: { label: 'Email to a recruiter', note: 'An email with a subject line, about 120 words.' },
  alumni: { label: 'LinkedIn note to an alumnus', note: 'A connection note under 300 characters.' },
  referral: { label: 'Referral request', note: 'A short message asking a senior for a referral to a specific role.' },
};
