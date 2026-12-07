import jsstream from 'stream';
import { Node } from '../../models/node';
import path from 'path';
import fs from 'fs';

import rdfParser from 'rdf-parse';
import { DataFactory } from 'n3';
import * as RDF from '@rdfjs/types';
import { Relation } from '../../models/relation';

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
// folder, and the view and relation targets are turned back into the same relative IRIs after the node is built, so a
// page that is read and written again keeps its references. Resolving them against '.' turned ./1 into /1.
// The relative IRIs never go into an n3 Store: n3 >= 1.17 reads an id that starts with '.' as a quoted triple.
const PLACEHOLDER_ORIGIN = 'http://ldes-producer.invalid';
const PLACEHOLDER_FOLDER = '/a/b/c/d/e/';
const PLACEHOLDER_BASE = `${PLACEHOLDER_ORIGIN}${PLACEHOLDER_FOLDER}`;

export function toRelative<T extends RDF.Term>(term: T): T {
  if (
    term.termType !== 'NamedNode' ||
    !term.value.startsWith(`${PLACEHOLDER_ORIGIN}/`)
  ) {
    return term;
  }
  const relative = path.posix.relative(
    PLACEHOLDER_FOLDER,
    new URL(term.value).pathname
  );
  return DataFactory.namedNode(
    relative.startsWith('..') ? relative : `./${relative}`
  ) as unknown as T;
}

export async function readNode(filePath: string): Promise<Node> {
  try {
    debugLog('reading node at', filePath);
    const store = await createStore(
      readTriplesStream(filePath, PLACEHOLDER_BASE)
    );
    debugLog('store', store);
    return withRelativeReferences(convertToNode(store));
  } catch (e) {
    throw new Error(`Something went wrong while converting file to node: ${e}`);
  }
}

function withRelativeReferences(read: Node): Node {
  const node = new Node({
    ...read.metadata,
    view: toRelative(read.metadata.view),
  });
  read.relationsMap.forEach((relation) =>
    node.add_relation(
      new Relation(
        relation.id,
        relation.type,
        relation.value,
        toRelative(relation.target),
        relation.targetId,
        relation.path
      )
    )
  );
  node.add_members(...read.members);
  return node;
}
