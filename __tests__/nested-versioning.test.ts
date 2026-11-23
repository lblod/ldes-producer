import { DataFactory, Store } from 'n3';
import TimeFragmenter from '../src/fragmenters/time-fragmenter';
import { Member } from '../src/models/member';
import { Config } from '../src/models/config';
const { namedNode, literal, quad, blankNode } = DataFactory;

const ZITTING = namedNode('http://ex.org/zitting/1');
const AGENDAPUNT = namedNode('http://ex.org/agendapunt/1');
const ORGAAN = namedNode('http://ex.org/orgaan/1');
const BEHANDELT = namedNode('http://data.vlaanderen.be/ns/besluit#behandelt');
const GEHOUDEN_DOOR = namedNode(
  'http://data.vlaanderen.be/ns/besluit#isGehoudenDoor'
);
const TITLE = namedNode('http://purl.org/dc/terms/title');
const IS_VERSION_OF = namedNode('http://purl.org/dc/terms/isVersionOf');

const fragmenter = new TimeFragmenter(
  {
    timeTreeRelationPath: 'http://www.w3.org/ns/prov#generatedAtTime',
    skolemPrefix: 'http://data.lblod.info/.well-known/genid#',
  } as Config,
  {
    folder: 'test',
    maxResourcesPerPage: 10,
    maxNodeCountPerSubFolder: 10,
    folderDepth: 1,
  }
);

function zitting(title: string) {
  return new Member(
    ZITTING,
    new Store([
      quad(ZITTING, BEHANDELT, AGENDAPUNT),
      quad(ZITTING, GEHOUDEN_DOOR, ORGAAN),
      quad(AGENDAPUNT, TITLE, literal(title)),
    ])
  );
}

describe('constructVersionedMember', () => {
  it('versions the nested resources, so two versions never describe the same subject', () => {
    const first = fragmenter.constructVersionedMember(zitting('foo'));
    const second = fragmenter.constructVersionedMember(zitting('bar'));

    for (const [version, title] of [
      [first, 'foo'],
      [second, 'bar'],
    ] as const) {
      const [agendapunt] = version.data.getObjects(version.id, BEHANDELT, null);
      expect(agendapunt.equals(AGENDAPUNT)).toBe(false);
      expect(version.data.getObjects(agendapunt, IS_VERSION_OF, null)).toEqual([
        AGENDAPUNT,
      ]);
      expect(version.data.getObjects(agendapunt, TITLE, null)).toEqual([
        literal(title),
      ]);
      // only linked to, not in the member: not versioned
      expect(version.data.getObjects(version.id, GEHOUDEN_DOOR, null)).toEqual([
        ORGAAN,
      ]);
      expect(version.data.getQuads(AGENDAPUNT, null, null, null)).toEqual([]);
    }
    const agendapunten = [first, second].map(
      (version) => version.data.getObjects(version.id, BEHANDELT, null)[0].value
    );
    expect(agendapunten[0]).not.toEqual(agendapunten[1]);
  });

  it('skolemizes blank nodes, with a new uri for every version', () => {
    const ADDRESS = namedNode('http://ex.org/address');
    const STREET = namedNode('http://ex.org/street');
    const withAddress = () =>
      new Member(
        ZITTING,
        new Store([
          quad(ZITTING, ADDRESS, blankNode('b0')),
          quad(blankNode('b0'), STREET, literal('Kerkstraat')),
        ])
      );
    const first = fragmenter.constructVersionedMember(withAddress());
    const second = fragmenter.constructVersionedMember(withAddress());

    const addresses = [first, second].map((version) => {
      const [address] = version.data.getObjects(version.id, ADDRESS, null);
      expect(address.termType).toBe('NamedNode');
      expect(address.value).toMatch(
        /^http:\/\/data\.lblod\.info\/\.well-known\/genid#.+/
      );
      expect(version.data.getObjects(address, STREET, null)).toEqual([
        literal('Kerkstraat'),
      ]);
      expect(
        version.data
          .getQuads(null, null, null, null)
          .some(
            (q) =>
              q.subject.termType === 'BlankNode' ||
              q.object.termType === 'BlankNode'
          )
      ).toBe(false);
      return address.value;
    });
    expect(addresses[0]).not.toEqual(addresses[1]);
  });
});
