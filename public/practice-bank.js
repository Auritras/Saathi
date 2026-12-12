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
