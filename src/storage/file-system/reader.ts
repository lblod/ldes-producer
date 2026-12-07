import jsstream from 'stream';
import { Node } from '../../models/node';
import path from 'path';
import fs from 'fs';

import rdfParser from 'rdf-parse';
import { DataFactory, Store } from 'n3';
import * as RDF from '@rdfjs/types';

import rdfSerializer from 'rdf-serialize';
import { convertToNode } from '../../converters/node-converters';
import { createStore, debugLog } from '../../utils/utils';

/**
 * Reads the triples in a file, assuming text/turtle.
 *
 * @param {string} file File path where the turtle file is stored.
 * @return {Stream} Stream containing all triples which were downloaded.
 */

export function convert(
  file: string,
  contentType: string,
  domainName: string,
  baseFolder: string
): NodeJS.ReadableStream {
  const triplesStream = readTriplesStream(
    file,
    domainName + path.relative(baseFolder, file)
  );
  return rdfSerializer.serialize(triplesStream, {
    contentType: contentType,
  });
}

function readTriplesStream(file: string, baseIRI = '.'): jsstream.Readable {
  if (!fs.existsSync(file)) {
    throw Error(`File does not exist: ${file}`);
  }
  const fileStream = fs.createReadStream(file);
  debugLog('filestream created');
  return rdfParser.parse(fileStream, {
    contentType: 'text/turtle',
    baseIRI,
  });
}

// Pages refer to each other with relative IRIs (./2, ../3/12). A page that is read is resolved against a placeholder
// folder, and its IRIs in that folder are turned back into the same relative IRIs, so a page that is read and
// written again keeps its references. Resolving them against '.' turned ./1 into /1.
const PLACEHOLDER_FOLDER = '/a/b/c/d/e/';
const PLACEHOLDER_BASE = `http://ldes-producer.invalid${PLACEHOLDER_FOLDER}`;

export function toRelative(term: RDF.Term): RDF.Term {
  if (
    term.termType !== 'NamedNode' ||
    !term.value.startsWith('http://ldes-producer.invalid/')
  ) {
    return term;
  }
  const relative = path.posix.relative(
    PLACEHOLDER_FOLDER,
    new URL(term.value).pathname
  );
  return DataFactory.namedNode(
    relative.startsWith('..') ? relative : `./${relative}`
  );
}

export async function readNode(filePath: string): Promise<Node> {
  try {
    debugLog('reading node at', filePath);
    const parsed = await createStore(
      readTriplesStream(filePath, PLACEHOLDER_BASE)
    );
    const store = new Store(
      parsed
        .getQuads(null, null, null, null)
        .map((q) =>
          DataFactory.quad(
            toRelative(q.subject) as RDF.Quad_Subject,
            q.predicate,
            toRelative(q.object) as RDF.Quad_Object,
            q.graph
          )
        )
    );
    debugLog('store', store);
    return convertToNode(store);
  } catch (e) {
    throw new Error(`Something went wrong while converting file to node: ${e}`);
  }
}
