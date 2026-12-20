import { handleGenome, type HttpReqLike, type HttpResLike } from './_lib/genomeService.js';

export default async function handler(req: HttpReqLike, res: HttpResLike): Promise<void> {
  await handleGenome(req, res);
}
