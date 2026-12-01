// The app loads words.json with fetch at boot; unit tests load it directly.
import { setWords } from '../../src/data';
import words from '../../src/data/words.json';
import type { Word } from '../../src/types';

setWords(words as Word[]);
