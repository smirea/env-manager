export interface LineDiff {
	added: string[];
	removed: string[];
}

// Lines pair up by `key`, so a formatter's quoting or indentation is not a change; lines whose key
// is empty, such as blank ones, are left out on both sides.
export function diffLines(before: string, after: string, key: (line: string) => string = line => line): LineDiff {
	const left = before.split('\n').filter(line => key(line) !== '');
	const right = after.split('\n').filter(line => key(line) !== '');
	const leftKeys = left.map(key);
	const rightKeys = right.map(key);
	const common = Array.from({ length: left.length + 1 }, () => Array.from({ length: right.length + 1 }, () => 0));
	for (let i = left.length - 1; i >= 0; i--) {
		for (let j = right.length - 1; j >= 0; j--) {
			common[i][j] =
				leftKeys[i] === rightKeys[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
		}
	}
	const diff: LineDiff = { added: [], removed: [] };
	let i = 0;
	let j = 0;
	while (i < left.length || j < right.length) {
		if (i < left.length && j < right.length && leftKeys[i] === rightKeys[j]) {
			i++;
			j++;
		} else if (j < right.length && (i === left.length || common[i][j + 1] >= common[i + 1][j])) {
			diff.added.push(right[j++]);
		} else {
			diff.removed.push(left[i++]);
		}
	}
	return diff;
}
