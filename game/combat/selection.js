/** 보스와 연습 패턴 ID를 확인한다. */
import { FIRST_BOSS, getBoss } from '../data.js';

const validBoss = (id) => (getBoss(id) ? id : FIRST_BOSS.id);

const validPattern = (id, bossId) =>
  id && getBoss(validBoss(bossId)).patterns.includes(id) ? id : null;

export { validBoss, validPattern };
