import { Fragmenter } from '../fragmenters/fragmenter';
import { Member } from './member';

export interface GetNodeOptions {
  folder: string;
  resource?: string;
  nodeId?: number;
  contentType: string;
}
export type AddDataOptions =
  | {
      folder: string;
      contentType: string;
      body: any;
      fragmenter?: string | Fragmenter | null | undefined;
      shape?: string;
    }
  | {
      folder: string;
      members: Member[];
      fragmenter?: string | Fragmenter | null | undefined;
      shape?: string;
    };
