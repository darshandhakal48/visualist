import { handleHealth, type HttpReqLike, type HttpResLike } from './_lib/genomeService.js';

export default function handler(req: HttpReqLike, res: HttpResLike): void {
  handleHealth(req, res);
}
