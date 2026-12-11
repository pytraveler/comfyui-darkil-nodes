const MAX_DIFF_CELLS = 250_000;

export function diffText(before, after) {
    if (before === after) return [{ kind: "same", text: before }];

    const pattern = before.includes("\n") || after.includes("\n")
        ? /[^\n]*\n|[^\n]+/g
        : /\s+|[\p{L}\p{N}_]+|[^\s]/gu;
    const left = before.match(pattern) || [];
    const right = after.match(pattern) || [];
    const parts = [];
    function append(kind, text) {
        if (!text) return;
        const last = parts.at(-1);
        if (last?.kind === kind) last.text += text;
        else parts.push({ kind, text });
    }

    let start = 0;
    while (start < left.length && start < right.length && left[start] === right[start]) {
        append("same", left[start++]);
    }
    let leftEnd = left.length;
    let rightEnd = right.length;
    while (leftEnd > start && rightEnd > start && left[leftEnd - 1] === right[rightEnd - 1]) {
        leftEnd--;
        rightEnd--;
    }

    const rows = leftEnd - start + 1;
    const cols = rightEnd - start + 1;
    if (rows * cols > MAX_DIFF_CELLS) {
        append("removed", left.slice(start, leftEnd).join(""));
        append("added", right.slice(start, rightEnd).join(""));
    } else {
        const lengths = new Uint32Array(rows * cols);
        for (let row = rows - 2; row >= 0; row--) {
            for (let col = cols - 2; col >= 0; col--) {
                const index = row * cols + col;
                lengths[index] = left[row + start] === right[col + start]
                    ? lengths[index + cols + 1] + 1
                    : Math.max(lengths[index + cols], lengths[index + 1]);
            }
        }

        let row = 0;
        let col = 0;
        while (row < rows - 1 && col < cols - 1) {
            const index = row * cols + col;
            if (left[row + start] === right[col + start]) {
                append("same", left[row++ + start]);
                col++;
            } else if (lengths[index + cols] >= lengths[index + 1]) {
                append("removed", left[row++ + start]);
            } else {
                append("added", right[col++ + start]);
            }
        }
        append("removed", left.slice(row + start, leftEnd).join(""));
        append("added", right.slice(col + start, rightEnd).join(""));
    }
    append("same", left.slice(leftEnd).join(""));
    return parts;
}
