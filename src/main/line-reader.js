'use strict';

/**
 * Bir alt süreç akışını satırlara böler.
 * launch.js ve loaders.js aynı davranışı kullanır; tek yerde tutulur.
 */
function streamLines(stream, onLine) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) onLine(line);
  });
  stream.on('end', () => {
    if (buffer) onLine(buffer);
    buffer = '';
  });
}

module.exports = { streamLines };
