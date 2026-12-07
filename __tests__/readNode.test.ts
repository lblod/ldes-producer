import { mkdtemp, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { DataFactory } from 'n3';
import { readNode, toRelative } from '../src/storage/file-system/reader';
import { convertToStream } from '../src/converters/node-converters';

// A page as written by the time fragmenter: the view and the relations point to other pages with relative IRIs.
const PAGE = `
@prefix tree: <https://w3id.org/tree#> .
@prefix ldes: <http://w3id.org/ldes#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

<http://example.com/stream> a ldes:EventStream, tree:Collection ;
  tree:view <./1> ;
  tree:member <http://example.com/versioned/1> .
<./1> a tree:Node ;
  tree:relation <http://example.com/relations/1>, <http://example.com/relations/2> .
<http://example.com/relations/1> a tree:GreaterThanOrEqualToRelation ;
  tree:value "2024-01-01T00:00:00Z"^^xsd:dateTime ;
  tree:node <./2> ;
  tree:path <http://www.w3.org/ns/prov#generatedAtTime> .
<http://example.com/relations/2> a tree:GreaterThanOrEqualToRelation ;
  tree:value "2024-02-01T00:00:00Z"^^xsd:dateTime ;
  tree:node <../3/12> ;
  tree:path <http://www.w3.org/ns/prov#generatedAtTime> .
<http://example.com/versioned/1> <http://purl.org/dc/terms/isVersionOf> <http://example.com/1> .
`;

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'ldes-producer-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

async function readPage() {
  const file = path.join(folder, '1.ttl');
  await writeFile(file, PAGE);
  return readNode(file);
}

describe('readNode', () => {
  it('keeps the view relative', async () => {
    // was /1 in 0.9.0
    const node = await readPage();
    expect(node.metadata.id).toBe(1);
    expect(node.metadata.view.value).toBe('./1');
  });

  it('keeps the relations relative, also to another folder', async () => {
    // were /2 and /3/12 in 0.9.0
    const node = await readPage();
    const targets = [...node.relationsMap.values()]
      .map((relation) => relation.target.value)
      .sort();
    expect(targets).toEqual(['../3/12', './2']);
  });

  it('leaves absolute IRIs alone', async () => {
    const node = await readPage();
    expect(node.metadata.stream.value).toBe('http://example.com/stream');
    expect(node.members.map((member) => member.id.value)).toEqual([
      'http://example.com/versioned/1',
    ]);
  });

  it('writes back the same references', async () => {
    const node = await readPage();
    const objects: string[] = [];
    await new Promise((resolve, reject) =>
      convertToStream(node)
        .on('data', (quad: { object: { value: string } }) =>
          objects.push(quad.object.value)
        )
        .on('end', resolve)
        .on('error', reject)
    );
    expect(objects).toEqual(expect.arrayContaining(['./1', './2', '../3/12']));
    expect(objects).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/^\/|ldes-producer\.invalid/)])
    );
  });
});

describe('toRelative', () => {
  const { namedNode, literal } = DataFactory;
  const base = 'http://ldes-producer.invalid/a/b/c/d/e/';

  it.each([
    ['1', './1'],
    ['12', './12'],
    ['../3/12', '../3/12'],
    ['../../x/4', '../../x/4'],
  ])('turns %s back into %s', (reference, expected) => {
    const resolved = new URL(reference, base).href;
    expect(toRelative(namedNode(resolved)).value).toBe(expected);
  });

  it('leaves other terms alone', () => {
    expect(toRelative(namedNode('http://example.com/1')).value).toBe(
      'http://example.com/1'
    );
    expect(toRelative(literal('./1')).termType).toBe('Literal');
  });
});
