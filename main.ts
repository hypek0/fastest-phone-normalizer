import fs from 'node:fs';
import path from 'node:path';

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const table = '1:-:10;20:0:8,9,10;27:0:9;30:-:10;31:0:9;32:0:8,9;33:0:9;34:-:9;39:-:6,7,8,9,10,11;40:0:9;41:0:9;44:0:9,10;45:-:8;46:0:7,8,9;47:-:8;48:-:9;49:0:6,7,8,9,10,11;51:0:8,9;52:-:10;55:0:10,11;56:-:9;60:0:8,9,10;61:0:9;64:0:8,9,10;65:-:8;66:0:8,9;81:0:9,10;82:0:8,9,10;84:0:9,10;86:0:10,11;90:0:10;91:0:10;92:0:9,10;94:0:9;212:0:9;234:0:8,10;254:0:9;351:-:9;353:0:7,8,9;380:0:9;420:-:9;852:-:8;886:0:8,9;966:0:9;971:0:8,9;972:0:8,9';
const byTwo = new Uint16Array(100);
const byThree = new Uint16Array(1000);
const trunkByCode = new Uint8Array(1000);
const lengthsByCode = new Uint16Array(1000);

for (const item of table.split(';')) {
  const fields = item.split(':');
  const code = Number(fields[0]);
  const codeLength = fields[0].length;
  const trunk = fields[1] === '0' ? 1 : 0;
  let mask = 0;
  for (const length of fields[2].split(',')) {
    mask |= 1 << Number(length);
  }
  const encoded = (codeLength << 14) | (trunk << 13) | mask;
  if (codeLength === 1) {
    byTwo[code] = encoded;
  } else if (codeLength === 2) {
    byTwo[code] = encoded;
  } else {
    byThree[code] = encoded;
  }
  trunkByCode[code] = trunk;
  lengthsByCode[code] = mask;
}

const invalidBytes = Buffer.from('INVALID\n');
const digitBytes = new Uint8Array(32);

function isLetterOrHash(value: number): boolean {
  return (value >= 65 && value <= 90) || (value >= 97 && value <= 122) || value === 35;
}

function lower(value: number): number {
  return value >= 65 && value <= 90 ? value + 32 : value;
}

function parseExtension(input: Buffer, start: number, end: number): number {
  let markerStart = start;
  while (markerStart < end && !isLetterOrHash(input[markerStart])) markerStart++;
  if (markerStart === end) return end;

  let cursor = markerStart;
  const first = lower(input[cursor]);
  if (first === 35) {
    cursor++;
  } else if (first === 120) {
    cursor++;
  } else if (first === 101) {
    if (cursor + 9 <= end &&
        lower(input[cursor + 1]) === 120 && lower(input[cursor + 2]) === 116 &&
        lower(input[cursor + 3]) === 101 && lower(input[cursor + 4]) === 110 &&
        lower(input[cursor + 5]) === 115 && lower(input[cursor + 6]) === 105 &&
        lower(input[cursor + 7]) === 111 && lower(input[cursor + 8]) === 110) {
      cursor += 9;
    } else if (cursor + 4 <= end &&
        lower(input[cursor + 1]) === 120 && lower(input[cursor + 2]) === 116) {
      cursor += 3;
      if (input[cursor] === 46) cursor++;
    } else {
      return -1;
    }
  } else {
    return -1;
  }

  while (cursor < end && (input[cursor] === 32 || input[cursor] === 9)) cursor++;
  const digitStart = cursor;
  while (cursor < end && input[cursor] >= 48 && input[cursor] <= 57) cursor++;
  const digitCount = cursor - digitStart;
  if (digitCount < 1 || digitCount > 6) return -1;
  while (cursor < end && (input[cursor] === 32 || input[cursor] === 9)) cursor++;
  return cursor === end ? markerStart : -1;
}

function normalize(input: Buffer, start: number, end: number, output: Buffer, outputAt: number): number {
  if (end > start && input[end - 1] === 13) end--;
  const numberEnd = parseExtension(input, start, end);
  if (numberEnd < 0) {
    invalidBytes.copy(output, outputAt);
    return outputAt + invalidBytes.length;
  }

  let digitCount = 0;
  let plusSeen = false;
  let digitSeen = false;
  let invalid = false;
  for (let i = start; i < numberEnd; i++) {
    const value = input[i];
    if (value >= 48 && value <= 57) {
      if (digitCount >= 19) {
        invalid = true;
      } else {
        digitBytes[digitCount++] = value;
      }
      digitSeen = true;
    } else if (value === 43) {
      if (plusSeen || digitSeen) invalid = true;
      plusSeen = true;
    } else if (value === 32 || value === 9 || value === 45 || value === 46 || value === 47 || value === 40 || value === 41) {
      // Formatting noise is ignored.
    } else {
      invalid = true;
    }
  }

  if (invalid || digitCount === 0) {
    invalidBytes.copy(output, outputAt);
    return outputAt + invalidBytes.length;
  }

  let digitStart = 0;
  if (!plusSeen) {
    if (digitCount >= 2 && digitBytes[0] === 48 && digitBytes[1] === 48) {
      digitStart = 2;
    } else if (digitCount >= 3 && digitBytes[0] === 48 && digitBytes[1] === 49 && digitBytes[2] === 49) {
      digitStart = 3;
    } else if (digitBytes[0] === 48) {
      invalidBytes.copy(output, outputAt);
      return outputAt + invalidBytes.length;
    } else if (digitCount === 10 && digitBytes[0] >= 50 && digitBytes[0] <= 57) {
      output[outputAt++] = 43;
      output[outputAt++] = 49;
      output.set(digitBytes.subarray(0, 10), outputAt);
      outputAt += 10;
      output[outputAt++] = 10;
      return outputAt;
    }
  }

  const remaining = digitCount - digitStart;
  if (remaining < 1) {
    invalidBytes.copy(output, outputAt);
    return outputAt + invalidBytes.length;
  }

  const firstTwo = remaining >= 2
    ? (digitBytes[digitStart] - 48) * 10 + digitBytes[digitStart + 1] - 48
    : 0;
  let code = firstTwo;
  let encoded = byTwo[firstTwo];
  if (encoded === 0 && remaining >= 3) {
    const firstThree = firstTwo * 10 + digitBytes[digitStart + 2] - 48;
    encoded = byThree[firstThree];
    code = firstThree;
  }
  if (encoded === 0 && digitBytes[digitStart] === 49) {
    encoded = byTwo[1];
    code = 1;
  }
  if (encoded === 0) {
    invalidBytes.copy(output, outputAt);
    return outputAt + invalidBytes.length;
  }

  const codeLength = encoded >>> 14;
  const trunk = (encoded & 0x2000) !== 0;
  let nationalStart = digitStart + codeLength;
  let nationalLength = digitCount - nationalStart;
  if (trunk && nationalLength > 0 && digitBytes[nationalStart] === 48) {
    nationalStart++;
    nationalLength--;
  }
  const lengthMask = encoded & 0xfff;
  if (nationalLength < 1 || (lengthMask & (1 << nationalLength)) === 0 || (digitBytes[nationalStart] === 48 && code !== 39) || (code === 1 && (digitBytes[nationalStart] < 50 || digitBytes[nationalStart] > 57))) {
    invalidBytes.copy(output, outputAt);
    return outputAt + invalidBytes.length;
  }

  output[outputAt++] = 43;
  for (let i = digitStart; i < digitStart + codeLength; i++) output[outputAt++] = digitBytes[i]; for (let i = nationalStart; i < nationalStart + nationalLength; i++) output[outputAt++] = digitBytes[i];
  output[outputAt++] = 10;
  return outputAt;
}

const files = fs.readdirSync(inputDir);
let inputName: string | undefined;
for (const file of files) {
  if (file.endsWith('.in')) {
    inputName = file;
    break;
  }
}
if (inputName === undefined) throw new Error('No .in file found');

const input = fs.readFileSync(path.join(inputDir, inputName));
let output = Buffer.allocUnsafe(Math.max(64, input.length + 1));
let outputLength = 0;
let lineStart = 0;
for (let i = 0; i < input.length; i++) {
  if (input[i] === 10) {
    if (outputLength + 20 > output.length) output = Buffer.concat([output, Buffer.allocUnsafe(Math.max(output.length, 1024))]);
    outputLength = normalize(input, lineStart, i, output, outputLength);
    lineStart = i + 1;
  }
}
if (lineStart < input.length) {
  if (outputLength + 20 > output.length) output = Buffer.concat([output, Buffer.allocUnsafe(Math.max(output.length, 1024))]);
  outputLength = normalize(input, lineStart, input.length, output, outputLength);
}

fs.mkdirSync(outputDir, { recursive: true });
const outputName = inputName.slice(0, -3) + '.out';
fs.writeFileSync(path.join(outputDir, outputName), output.subarray(0, outputLength));
