/*
 * 이름 풀 — 가상 인물·왕국·드래곤 이름 조합용
 */
import { pick, randInt } from '../sim/rng.js';

export const SURNAMES = [
  '김', '이', '박', '최', '정', '강', '조', '윤', '장', '임',
  '한', '오', '서', '신', '권', '황', '안', '송', '전', '홍',
  '유', '고', '문', '양', '손', '배', '백', '허', '남', '심'
];

export const MALE_NAMES = [
  '서준', '도윤', '하준', '지훈', '시우', '민재', '건우', '현우', '준서', '유준',
  '지호', '태양', '승우', '재민', '우진', '선우', '연우', '정우', '지후', '은우',
  '윤호', '성민', '동현', '규민', '태민', '찬영', '준혁', '재현', '시윤', '하람'
];

export const FEMALE_NAMES = [
  '서연', '지우', '하은', '지유', '수아', '유나', '채원', '다은', '예린', '소율',
  '지민', '나윤', '하린', '세아', '아린', '시은', '윤서', '단아', '가은', '예서',
  '소민', '민서', '채아', '하율', '유진', '은지', '수빈', '지아', '나은', '설아'
];

export const KINGDOM_NAMES = [
  '아르카디아', '솔라리스', '발할라', '엘도라도', '아발론', '드라코니아',
  '실바니아', '오리온', '루멘', '타이탄', '아스가르드', '제피로스',
  '미라지', '펜드라곤', '크로노스', '노바리스', '하이룬', '세레니아',
  '판도라', '아틀란티스', '무라사키', '알카디아', '골든헤임', '스타폴'
];

export const DRAGON_NAMES = [
  '이그니스', '바하무트', '드라코', '살라만더', '페르니르', '스마우그',
  '니드호그', '라그나', '블레이즈', '인페르노'
];

export const HERO_TITLES = ['용사', '기사', '수호자', '영웅', '성기사'];

export function randomHumanName(world, gender) {
  const sur = pick(world, SURNAMES);
  const given = pick(world, gender === 'f' ? FEMALE_NAMES : MALE_NAMES);
  return `${sur}${given}`;
}

export function randomKingdomName(world, usedNames) {
  const used = usedNames || new Set();
  const free = KINGDOM_NAMES.filter((n) => !used.has(n));
  if (free.length > 0) return pick(world, free);
  return `${pick(world, KINGDOM_NAMES)} ${randInt(world, 2, 9)}세`;
}

export function randomDragonName(world) {
  return pick(world, DRAGON_NAMES);
}
