/*
 * 《REAL WORLD HUMAN LIFE EVENTS》 — 17개 카테고리 × 240가지 인생 사건
 *  - 각 사건: 번호(id) · 카테고리 · 이름 · 발생 조건(연령/직업/상황) · 대상(인간/도시/국가/세계) ·
 *    실제 수치 효과(wealth/health/happiness/faith/fame/intel/safety/gdp/science/population) ·
 *    역사 기록 텍스트 · 채팅 명령 매칭용 키워드
 *  - 자동 발생: humans.js 일별 루프에서 rollHumanLifeEvent / rollWorldLifeEvent 호출
 *  - 수동 실행: commandParser.js 에서 findLifeEvent(텍스트) 로 매칭 → applyLifeEvent
 */
import { rand, clamp, round } from '../compat/v2core.js';
import { secondsToParts } from '../compat/v2core.js';
import { logEvent } from '../compat/v2core.js';
import { computeAverageLevel } from '../compat/helpers.js';

export const LIFE_EVENT_CATEGORIES = [
{
"name": "출생과 성장",
"icon": "👶",
"historyType": "human"
},
{
"name": "교육과 학업",
"icon": "📚",
"historyType": "human"
},
{
"name": "직업과 커리어",
"icon": "💼",
"historyType": "human"
},
{
"name": "재산과 경제",
"icon": "💰",
"historyType": "human"
},
{
"name": "연애와 결혼",
"icon": "💞",
"historyType": "human"
},
{
"name": "가족과 관계",
"icon": "👪",
"historyType": "human"
},
{
"name": "건강과 질병",
"icon": "⚕️",
"historyType": "human"
},
{
"name": "사고와 역경",
"icon": "⚠️",
"historyType": "human"
},
{
"name": "명예와 성취",
"icon": "🏆",
"historyType": "human"
},
{
"name": "취미와 문화",
"icon": "🎨",
"historyType": "human"
},
{
"name": "사회와 정치",
"icon": "🏛",
"historyType": "human"
},
{
"name": "범죄와 법률",
"icon": "⚖️",
"historyType": "human"
},
{
"name": "종교와 영성",
"icon": "⛪",
"historyType": "human"
},
{
"name": "도시와 재난",
"icon": "🌪️",
"historyType": "city"
},
{
"name": "국가와 세계",
"icon": "🌍",
"historyType": "world"
},
{
"name": "과학과 발견",
"icon": "🔬",
"historyType": "world"
},
{
"name": "자연과 환경",
"icon": "🌱",
"historyType": "world"
}
];

export const LIFE_EVENTS = [
{
"id": 1,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "쌍둥이 출산",
"keywords": [
"쌍둥이",
"쌍둥이 출산"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 12,
"fame": 2
},
"text": "{name}의 가정에 쌍둥이가 태어났다!",
"historyType": "human"
},
{
"id": 2,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "첫 걸음마",
"keywords": [
"첫 걸음마",
"아기 걸음"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 6
},
"text": "아기가 첫 걸음마를 떼어 가족이 환호했다.",
"historyType": "human"
},
{
"id": 3,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "조기 입학",
"keywords": [
"조기 입학",
"영재 입학"
],
"scope": "human",
"cond": "youth",
"effects": {
"intel": 3,
"fame": 1
},
"text": "{name}이(가) 또래보다 빨리 입학해 주목받았다.",
"historyType": "human"
},
{
"id": 4,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "유학",
"keywords": [
"유학",
"해외 유학"
],
"scope": "human",
"cond": "youth",
"effects": {
"intel": 5,
"wealth": -800,
"fame": 2
},
"text": "{name}이(가) 해외로 유학을 떠나 견문을 넓혔다.",
"historyType": "human"
},
{
"id": 5,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "전학",
"keywords": [
"전학"
],
"scope": "human",
"cond": "student",
"effects": {
"happiness": -2,
"intel": 1
},
"text": "새 학교로 전학해 적응하느라 바빴다.",
"historyType": "human"
},
{
"id": 6,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "사춘기 반항",
"keywords": [
"사춘기",
"반항기"
],
"scope": "human",
"cond": "youth",
"effects": {
"happiness": -4,
"fame": -1
},
"text": "{name}이(가) 사춘기를 겪으며 가족과 부딪혔다.",
"historyType": "human"
},
{
"id": 7,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "어린이 대회 수상",
"keywords": [
"어린이 대회",
"글짓기 대회"
],
"scope": "human",
"cond": "youth",
"effects": {
"fame": 4,
"wealth": 100
},
"text": "어린이 대회에서 상을 받아 상금을 얻었다.",
"historyType": "human"
},
{
"id": 8,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "가족 여행",
"keywords": [
"가족 여행"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 8,
"wealth": -200
},
"text": "가족과 함께 떠난 여행이 좋은 추억이 되었다.",
"historyType": "human"
},
{
"id": 9,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "독립",
"keywords": [
"독립하다",
"분가"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": 5,
"wealth": -300
},
"text": "{name}이(가) 부모 곁을 떠나 독립했다.",
"historyType": "human"
},
{
"id": 10,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "첫 생일잔치",
"keywords": [
"생일잔치",
"생일 파티"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 5
},
"text": "생일잔치를 열고 축하를 받았다.",
"historyType": "human"
},
{
"id": 11,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "친구 사귐",
"keywords": [
"새 친구",
"친구 사귐"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 5,
"fame": 1
},
"text": "새로운 친구를 사귀어 하루하루가 즐거워졌다.",
"historyType": "human"
},
{
"id": 12,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "말더듬 극복",
"keywords": [
"말더듬 극복"
],
"scope": "human",
"cond": "youth",
"effects": {
"happiness": 6,
"fame": 2
},
"text": "긴 노력 끝에 말더듬을 극복하고 자신감을 얻었다.",
"historyType": "human"
},
{
"id": 13,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "어른으로 성장",
"keywords": [
"성장통",
"성년"
],
"scope": "human",
"cond": "youth",
"effects": {
"health": 3,
"happiness": 3
},
"text": "아픈 성장통을 지나 한 뼘 더 자랐다.",
"historyType": "human"
},
{
"id": 14,
"category": "출생과 성장",
"categoryIcon": "👶",
"icon": "👶",
"name": "고향 떠나기",
"keywords": [
"고향 떠나기",
"상경"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": -3,
"wealth": 200
},
"text": "고향을 떠나 새로운 도시로 향했다.",
"historyType": "human"
},
{
"id": 15,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "시험 만점",
"keywords": [
"시험 만점",
"만점"
],
"scope": "human",
"cond": "student",
"effects": {
"intel": 4,
"fame": 3,
"happiness": 8
},
"text": "{name}이(가) 시험에서 만점을 받아 화제가 되었다.",
"historyType": "human"
},
{
"id": 16,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "장학금 수령",
"keywords": [
"장학금"
],
"scope": "human",
"cond": "student",
"effects": {
"wealth": 1200,
"intel": 2,
"fame": 2
},
"text": "성적이 우수해 장학금 $1,200을 받았다.",
"historyType": "human"
},
{
"id": 17,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "대학 입학",
"keywords": [
"대학 입학",
"대학 합격"
],
"scope": "human",
"cond": "youth",
"effects": {
"intel": 4,
"fame": 2,
"happiness": 8
},
"text": "꿈에 그리던 대학에 입학했다.",
"historyType": "human"
},
{
"id": 18,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "대학 낙방",
"keywords": [
"낙방",
"대학 떨어"
],
"scope": "human",
"cond": "youth",
"effects": {
"happiness": -10,
"intel": 1
},
"text": "대학 입시에 떨어져 좌절했지만 다시 마음을 다잡았다.",
"historyType": "human"
},
{
"id": 19,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "학위 취득",
"keywords": [
"학위",
"박사"
],
"scope": "human",
"cond": "adult",
"effects": {
"intel": 6,
"fame": 4
},
"text": "{name}이(가) 학위를 취득해 학계의 주목을 받았다.",
"historyType": "human"
},
{
"id": 20,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "도서관 올빼미",
"keywords": [
"도서관",
"밤샘 공부"
],
"scope": "human",
"cond": "student",
"effects": {
"intel": 3,
"health": -2
},
"text": "도서관에서 밤을 새우며 공부해 지식이 늘었다.",
"historyType": "human"
},
{
"id": 21,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "학업 중단",
"keywords": [
"학업 중단",
"자퇴"
],
"scope": "human",
"cond": "student",
"effects": {
"happiness": -5,
"wealth": 200
},
"text": "학업을 중단하고 일찍 사회에 나섰다.",
"historyType": "human"
},
{
"id": 22,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "외국어 마스터",
"keywords": [
"외국어",
"통역"
],
"scope": "human",
"cond": "any",
"effects": {
"intel": 4,
"fame": 2
},
"text": "외국어를 완벽히 익혀 통역사로 활약했다.",
"historyType": "human"
},
{
"id": 23,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "수학 경시대회 입상",
"keywords": [
"수학 경시대회",
"올림피아드"
],
"scope": "human",
"cond": "student",
"effects": {
"intel": 4,
"fame": 3
},
"text": "수학 경시대회에서 입상해 상패를 받았다.",
"historyType": "human"
},
{
"id": 24,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "교환 학생",
"keywords": [
"교환 학생"
],
"scope": "human",
"cond": "student",
"effects": {
"intel": 4,
"happiness": 5,
"wealth": -300
},
"text": "교환 학생으로 외국에서 한 학기를 보냈다.",
"historyType": "human"
},
{
"id": 25,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "독학으로 자격증",
"keywords": [
"자격증",
"독학"
],
"scope": "human",
"cond": "adult",
"effects": {
"intel": 3,
"wealth": 300
},
"text": "독학으로 자격증을 취득해 새 길이 열렸다.",
"historyType": "human"
},
{
"id": 26,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "논문 발표",
"keywords": [
"논문 발표",
"논문"
],
"scope": "human",
"cond": "adult",
"effects": {
"intel": 4,
"fame": 4
},
"text": "학회에서 논문을 발표해 학자들의 박수를 받았다.",
"historyType": "human"
},
{
"id": 27,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "과외 교사",
"keywords": [
"과외",
"과외 알바"
],
"scope": "human",
"cond": "student",
"effects": {
"wealth": 300,
"intel": 1
},
"text": "과외를 하며 학비를 벌었다.",
"historyType": "human"
},
{
"id": 28,
"category": "교육과 학업",
"categoryIcon": "📚",
"icon": "📚",
"name": "졸업식",
"keywords": [
"졸업식",
"졸업"
],
"scope": "human",
"cond": "student",
"effects": {
"happiness": 8,
"fame": 1
},
"text": "졸업식을 끝으로 새로운 출발선에 섰다.",
"historyType": "human"
},
{
"id": 29,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "승진",
"keywords": [
"승진"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": 600,
"fame": 3,
"happiness": 8
},
"text": "{name}이(가) 승진해 월급이 올랐다.",
"historyType": "human"
},
{
"id": 30,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "해고",
"keywords": [
"해고",
"잘렸"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": -300,
"happiness": -12
},
"text": "갑작스러운 해고를 당해 충격에 빠졌다.",
"historyType": "human"
},
{
"id": 31,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "창업 성공",
"keywords": [
"창업",
"사업 시작"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": 1500,
"fame": 4,
"gdp": 0.2
},
"text": "{name}이(가) 창업에 성공해 사업이 번창했다.",
"historyType": "human"
},
{
"id": 32,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "창업 실패",
"keywords": [
"사업 실패",
"폐업"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": -1200,
"happiness": -12
},
"text": "창업한 사업이 문을 닫아 빚만 남았다.",
"historyType": "human"
},
{
"id": 33,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "이직",
"keywords": [
"이직"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": 300,
"happiness": 3
},
"text": "더 나은 조건을 찾아 이직했다.",
"historyType": "human"
},
{
"id": 34,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "첫 출근",
"keywords": [
"첫 출근",
"취직"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": 200,
"happiness": 6,
"fame": 1
},
"text": "{name}이(가) 첫 출근을 하며 사회생활을 시작했다.",
"historyType": "human"
},
{
"id": 35,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "연봉 협상 성공",
"keywords": [
"연봉 협상",
"연봉"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": 500,
"happiness": 5
},
"text": "연봉 협상에서 좋은 조건을 얻어냈다.",
"historyType": "human"
},
{
"id": 36,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "명예 퇴직",
"keywords": [
"명예 퇴직",
"정년"
],
"scope": "human",
"cond": "senior",
"effects": {
"wealth": 800,
"happiness": 4
},
"text": "오랜 직장 생활을 마치고 명예 퇴직했다.",
"historyType": "human"
},
{
"id": 37,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "프리랜서 전향",
"keywords": [
"프리랜서",
"독립 사업"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": 200,
"happiness": 5,
"fame": 2
},
"text": "프리랜서로 전향해 자유로운 삶을 얻었다.",
"historyType": "human"
},
{
"id": 38,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "동료와 갈등",
"keywords": [
"직장 갈등",
"동료 갈등"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": -6,
"fame": -1
},
"text": "동료와의 갈등으로 마음고생이 심했다.",
"historyType": "human"
},
{
"id": 39,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "업무 우수상",
"keywords": [
"우수상",
"사내 표창"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 5,
"wealth": 300
},
"text": "업무 성과를 인정받아 우수상을 받았다.",
"historyType": "human"
},
{
"id": 40,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "파견 근무",
"keywords": [
"파견 근무"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": 300,
"intel": 2
},
"text": "해외 지사로 파견 근무를 다녀왔다.",
"historyType": "human"
},
{
"id": 41,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "아르바이트 경험",
"keywords": [
"아르바이트"
],
"scope": "human",
"cond": "youth",
"effects": {
"wealth": 150,
"happiness": 1
},
"text": "아르바이트로 첫 월급을 손에 쥐었다.",
"historyType": "human"
},
{
"id": 42,
"category": "직업과 커리어",
"categoryIcon": "💼",
"icon": "💼",
"name": "명강사 데뷔",
"keywords": [
"강사",
"명강사"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 5,
"wealth": 400
},
"text": "강단에 서서 청중의 박수를 받았다.",
"historyType": "human"
},
{
"id": 43,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "복권 당첨",
"keywords": [
"복권",
"로또",
"복권 당첨"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": 50000,
"happiness": 20,
"fame": 5
},
"text": "{name}이(가) 복권에 당첨되어 $50,000을 얻었다!",
"historyType": "human"
},
{
"id": 44,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "파산",
"keywords": [
"파산"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -999999,
"happiness": -15
},
"text": "빚더미에 앉아 파산 선고를 받았다.",
"historyType": "human"
},
{
"id": 45,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "투자 성공",
"keywords": [
"투자 성공",
"주식 대박"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": 2000,
"happiness": 10,
"gdp": 0.1
},
"text": "투자에 성공해 큰 수익을 올렸다.",
"historyType": "human"
},
{
"id": 46,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "투자 실패",
"keywords": [
"투자 실패",
"주식 폭락"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -1500,
"happiness": -10
},
"text": "투자에 실패해 큰 손실을 봤다.",
"historyType": "human"
},
{
"id": 47,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "집 장만",
"keywords": [
"집 장만",
"내 집 마련"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": -3000,
"happiness": 15,
"fame": 2
},
"text": "꿈에 그리던 내 집을 마련했다.",
"historyType": "human"
},
{
"id": 48,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "보금자리 마련",
"keywords": [
"이사",
"새 집"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": -400,
"happiness": 6
},
"text": "새 집으로 이사해 기분 좋은 하루를 보냈다.",
"historyType": "human"
},
{
"id": 49,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "세금 폭탄",
"keywords": [
"세금",
"세금 고지서"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": -500,
"happiness": -5
},
"text": "예상치 못한 세금 고지서에 눈이 번쩍 뜨였다.",
"historyType": "human"
},
{
"id": 50,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "저축 목표 달성",
"keywords": [
"저축",
"목돈"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": 800,
"happiness": 8
},
"text": "꾸준히 저축한 끝에 목돈을 마련했다.",
"historyType": "human"
},
{
"id": 51,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "보험금 수령",
"keywords": [
"보험금"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": 1200,
"health": 2
},
"text": "보험금이 지급되어 급한 불을 껐다.",
"historyType": "human"
},
{
"id": 52,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "부채 청산",
"keywords": [
"빚 갚기",
"부채 청산"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": 200,
"happiness": 12
},
"text": "모든 빚을 청산하고 홀가분해졌다.",
"historyType": "human"
},
{
"id": 53,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "사기 피해",
"keywords": [
"사기 피해",
"보이스피싱"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -800,
"happiness": -12
},
"text": "사기를 당해 소중한 돈을 잃었다.",
"historyType": "human"
},
{
"id": 54,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "현금 부자",
"keywords": [
"현금 부자",
"횡재"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": 3000,
"happiness": 10
},
"text": "뜻밖의 횡재로 큰 돈을 만졌다.",
"historyType": "human"
},
{
"id": 55,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "경매 낙찰",
"keywords": [
"경매"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -600,
"happiness": 6
},
"text": "경매에서 물건을 낙찰받았다.",
"historyType": "human"
},
{
"id": 56,
"category": "재산과 경제",
"categoryIcon": "💰",
"icon": "💰",
"name": "알뜰살뜰",
"keywords": [
"알뜰",
"절약"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": 400,
"happiness": 2
},
"text": "알뜰살뜰 절약해 목돈을 모았다.",
"historyType": "human"
},
{
"id": 57,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "첫사랑",
"keywords": [
"첫사랑"
],
"scope": "human",
"cond": "youth",
"effects": {
"happiness": 12,
"fame": 1
},
"text": "{name}이(가) 첫사랑에 빠져 세상이 달라 보였다.",
"historyType": "human"
},
{
"id": 58,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "고백 성공",
"keywords": [
"고백 성공",
"고백"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": 15,
"fame": 2
},
"text": "용기를 내 고백이 성공해 연인이 되었다.",
"historyType": "human"
},
{
"id": 59,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "실연",
"keywords": [
"실연",
"이별",
"차였"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": -15
},
"text": "이별을 겪고 한동안 마음이 무거웠다.",
"historyType": "human"
},
{
"id": 60,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "청혼",
"keywords": [
"청혼",
"프로포즈"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": 18,
"fame": 2
},
"text": "가슴 떨리는 청혼이 성공했다!",
"historyType": "human"
},
{
"id": 61,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "결혼식",
"keywords": [
"결혼",
"결혼식"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": 20,
"fame": 3,
"wealth": -1000
},
"text": "화려한 결혼식을 올리고 부부가 되었다.",
"historyType": "human"
},
{
"id": 62,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "이혼",
"keywords": [
"이혼",
"별거"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": -18,
"wealth": -800,
"fame": -2
},
"text": "이혼을 결심하고 각자의 길을 걷게 되었다.",
"historyType": "human"
},
{
"id": 63,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "신혼여행",
"keywords": [
"신혼여행"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": 15,
"wealth": -600
},
"text": "신혼여행에서 꿈같은 시간을 보냈다.",
"historyType": "human"
},
{
"id": 64,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "연애 편지",
"keywords": [
"연애 편지",
"러브레터"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 6,
"fame": 1
},
"text": "손편지 한 통에 설렘이 가득했다.",
"historyType": "human"
},
{
"id": 65,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "소개팅",
"keywords": [
"소개팅",
"맞선"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": 6,
"fame": 1
},
"text": "소개팅에서 좋은 사람을 만났다.",
"historyType": "human"
},
{
"id": 66,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "결혼기념일",
"keywords": [
"결혼기념일"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": 8,
"wealth": -100
},
"text": "결혼기념일을 맞아 배우자와 행복한 하루를 보냈다.",
"historyType": "human"
},
{
"id": 67,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "연인과 다툼",
"keywords": [
"연인 다툼",
"연인 싸움"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": -8
},
"text": "연인과 사소한 일로 크게 다퉜다.",
"historyType": "human"
},
{
"id": 68,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "재회",
"keywords": [
"재회",
"오랜 연인"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": 12,
"fame": 1
},
"text": "오랜 시간 만에 연인과 극적으로 재회했다.",
"historyType": "human"
},
{
"id": 69,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "약혼",
"keywords": [
"약혼"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": 12,
"wealth": -300
},
"text": "약혼식을 올리고 결혼을 약속했다.",
"historyType": "human"
},
{
"id": 70,
"category": "연애와 결혼",
"categoryIcon": "💞",
"icon": "💞",
"name": "짝사랑",
"keywords": [
"짝사랑"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": -3,
"intel": 1
},
"text": "이뤄지지 못한 짝사랑에 마음을 앓았다.",
"historyType": "human"
},
{
"id": 71,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "아이 출산",
"keywords": [
"출산",
"아이 출산"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": 18,
"wealth": -300,
"fame": 1
},
"text": "새 생명이 태어나 가정이 기쁨으로 가득 찼다.",
"historyType": "human"
},
{
"id": 72,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "가족 화해",
"keywords": [
"가족 화해",
"화해"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 10,
"faith": 1
},
"text": "오랜 갈등 끝에 가족과 화해의 포옹을 했다.",
"historyType": "human"
},
{
"id": 73,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "부모 간호",
"keywords": [
"부모 간호",
"간호"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": -4,
"wealth": -400,
"faith": 2
},
"text": "병든 부모를 지극정성으로 간호했다.",
"historyType": "human"
},
{
"id": 74,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "형제와 다툼",
"keywords": [
"형제 다툼",
"남매 다툼"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": -5
},
"text": "형제와 재산 문제로 크게 다퉜다.",
"historyType": "human"
},
{
"id": 75,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "손주 탄생",
"keywords": [
"손주",
"손자",
"손녀"
],
"scope": "human",
"cond": "senior",
"effects": {
"happiness": 20,
"fame": 1
},
"text": "손주가 태어나 얼굴에 웃음꽃이 폈다.",
"historyType": "human"
},
{
"id": 76,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "가족 모임",
"keywords": [
"가족 모임",
"명절"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 8,
"wealth": -100
},
"text": "온 가족이 모여 즐거운 명절을 보냈다.",
"historyType": "human"
},
{
"id": 77,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "친구와 의리",
"keywords": [
"친구 도움",
"의리"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 6,
"wealth": 200,
"fame": 2
},
"text": "친구가 위기의 순간에 손을 내밀어 주었다.",
"historyType": "human"
},
{
"id": 78,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "이웃과 불화",
"keywords": [
"이웃 불화",
"층간소음"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": -6
},
"text": "이웃과의 갈등으로 신경이 쓰였다.",
"historyType": "human"
},
{
"id": 79,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "봉사 활동",
"keywords": [
"봉사",
"자원봉사"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 4,
"happiness": 8,
"faith": 2
},
"text": "자원봉사에 참여해 보람을 느꼈다.",
"historyType": "human"
},
{
"id": 80,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "기부",
"keywords": [
"기부",
"성금"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -500,
"fame": 5,
"happiness": 8,
"faith": 2
},
"text": "어려운 이웃에 기부하며 마음이 따뜻해졌다.",
"historyType": "human"
},
{
"id": 81,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "반려동물 입양",
"keywords": [
"반려동물",
"강아지 입양",
"고양이 입양"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 10,
"wealth": -200
},
"text": "반려동물을 입양해 가족이 하나 늘었다.",
"historyType": "human"
},
{
"id": 82,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "이별의 아픔",
"keywords": [
"친구 이별",
"멀리 이사"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": -5
},
"text": "가까운 친구가 멀리 떠나 아쉬움이 컸다.",
"historyType": "human"
},
{
"id": 83,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "가족 환갑잔치",
"keywords": [
"환갑",
"칠순"
],
"scope": "human",
"cond": "senior",
"effects": {
"happiness": 12,
"fame": 2
},
"text": "환갑잔치를 맞아 가족들의 축하를 받았다.",
"historyType": "human"
},
{
"id": 84,
"category": "가족과 관계",
"categoryIcon": "👪",
"icon": "👪",
"name": "상속",
"keywords": [
"상속",
"유산"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": 2500,
"happiness": -4
},
"text": "가족의 유산을 상속받았다.",
"historyType": "human"
},
{
"id": 85,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "감기 몸살",
"keywords": [
"감기"
],
"scope": "human",
"cond": "any",
"effects": {
"health": -8,
"happiness": -3
},
"text": "감기 몸살로 며칠 앓아누웠다.",
"historyType": "human"
},
{
"id": 86,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "완치",
"keywords": [
"완치",
"쾌차"
],
"scope": "human",
"cond": "any",
"effects": {
"health": 15,
"happiness": 12,
"faith": 2
},
"text": "오랜 병이 완치되어 기쁨을 만끽했다.",
"historyType": "human"
},
{
"id": 87,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "건강검진",
"keywords": [
"건강검진"
],
"scope": "human",
"cond": "adult",
"effects": {
"health": 5,
"wealth": -150
},
"text": "건강검진을 받고 생활 습관을 고쳤다.",
"historyType": "human"
},
{
"id": 88,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "마라톤 완주",
"keywords": [
"마라톤",
"마라톤 완주"
],
"scope": "human",
"cond": "any",
"effects": {
"health": 8,
"fame": 3,
"happiness": 10
},
"text": "마라톤을 완주하며 성취감을 얻었다.",
"historyType": "human"
},
{
"id": 89,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "수술",
"keywords": [
"수술"
],
"scope": "human",
"cond": "any",
"effects": {
"health": -12,
"wealth": -1000,
"happiness": -5
},
"text": "큰 수술을 받고 병상에 누웠다.",
"historyType": "human"
},
{
"id": 90,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "입원",
"keywords": [
"입원"
],
"scope": "human",
"cond": "any",
"effects": {
"health": -10,
"wealth": -500,
"happiness": -6
},
"text": "병원에 입원해 치료를 받았다.",
"historyType": "human"
},
{
"id": 91,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "금연 성공",
"keywords": [
"금연"
],
"scope": "human",
"cond": "adult",
"effects": {
"health": 10,
"happiness": 6
},
"text": "금연에 성공해 몸이 한결 가벼워졌다.",
"historyType": "human"
},
{
"id": 92,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "다이어트 성공",
"keywords": [
"다이어트"
],
"scope": "human",
"cond": "any",
"effects": {
"health": 6,
"happiness": 8,
"fame": 1
},
"text": "다이어트에 성공해 자신감이 올라갔다.",
"historyType": "human"
},
{
"id": 93,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "만성 피로",
"keywords": [
"만성 피로",
"과로"
],
"scope": "human",
"cond": "adult",
"effects": {
"health": -8,
"happiness": -5
},
"text": "과로로 만성 피로에 시달렸다.",
"historyType": "human"
},
{
"id": 94,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "정신적 번아웃",
"keywords": [
"번아웃",
"우울감"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": -15,
"health": -5
},
"text": "번아웃이 찾아와 모든 것이 지겹게 느껴졌다.",
"historyType": "human"
},
{
"id": 95,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "명상 치유",
"keywords": [
"명상"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 8,
"health": 3,
"faith": 1
},
"text": "명상을 통해 마음의 평화를 찾았다.",
"historyType": "human"
},
{
"id": 96,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "영양제 챙김",
"keywords": [
"영양제",
"건강식"
],
"scope": "human",
"cond": "any",
"effects": {
"health": 4,
"wealth": -100
},
"text": "영양제와 건강식을 챙겨 먹으며 컨디션을 회복했다.",
"historyType": "human"
},
{
"id": 97,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "치료 성공",
"keywords": [
"치료 성공",
"병 회복"
],
"scope": "human",
"cond": "any",
"effects": {
"health": 12,
"happiness": 10
},
"text": "꾸준한 치료 끝에 건강을 되찾았다.",
"historyType": "human"
},
{
"id": 98,
"category": "건강과 질병",
"categoryIcon": "⚕️",
"icon": "⚕️",
"name": "사고 부상",
"keywords": [
"부상",
"골절"
],
"scope": "human",
"cond": "any",
"effects": {
"health": -15,
"wealth": -400
},
"text": "사고로 다쳐 깁스를 하고 지냈다.",
"historyType": "human"
},
{
"id": 99,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "교통사고",
"keywords": [
"교통사고"
],
"scope": "human",
"cond": "any",
"effects": {
"health": -18,
"wealth": -600,
"happiness": -10
},
"text": "교통사고를 당해 병원 신세를 졌다.",
"historyType": "human"
},
{
"id": 100,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "화재",
"keywords": [
"화재",
"불이 나"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -1200,
"health": -8,
"happiness": -12
},
"text": "불이 나 집과 재산이 큰 피해를 입었다.",
"historyType": "human"
},
{
"id": 101,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "도난",
"keywords": [
"도난",
"도둑"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -500,
"happiness": -8
},
"text": "소중한 물건을 도둑맞았다.",
"historyType": "human"
},
{
"id": 102,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "태풍 피해",
"keywords": [
"태풍 피해"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -400,
"health": -4,
"happiness": -6
},
"text": "태풍으로 집이 무너져 피해를 입었다.",
"historyType": "human"
},
{
"id": 103,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "지진 피해",
"keywords": [
"지진 피해"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -800,
"health": -6,
"happiness": -10
},
"text": "지진으로 삶터가 무너졌다.",
"historyType": "human"
},
{
"id": 104,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "홍수 피해",
"keywords": [
"홍수 피해"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -600,
"health": -4,
"happiness": -8
},
"text": "홍수로 마을이 물에 잠겼다.",
"historyType": "human"
},
{
"id": 105,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "길 잃음",
"keywords": [
"길 잃음",
"미아"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": -6
},
"text": "낯선 거리에서 길을 잃어 큰 고생을 했다.",
"historyType": "human"
},
{
"id": 106,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "고립 구조",
"keywords": [
"조난",
"구조"
],
"scope": "human",
"cond": "any",
"effects": {
"health": -6,
"fame": 2,
"happiness": 5
},
"text": "조난 끝에 극적으로 구조되었다.",
"historyType": "human"
},
{
"id": 107,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "가뭄 피해",
"keywords": [
"가뭄 피해"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -300,
"health": -3
},
"text": "가뭄으로 농사를 망쳐 수확이 줄었다.",
"historyType": "human"
},
{
"id": 108,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "범죄 피해",
"keywords": [
"범죄 피해",
"강도를 당"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -700,
"health": -5,
"happiness": -10
},
"text": "범죄 피해를 입어 큰 충격에 빠졌다.",
"historyType": "human"
},
{
"id": 109,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "낙상",
"keywords": [
"낙상",
"미끄러"
],
"scope": "human",
"cond": "any",
"effects": {
"health": -8,
"happiness": -4
},
"text": "길에서 미끄러져 다쳤다.",
"historyType": "human"
},
{
"id": 110,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "화상",
"keywords": [
"화상",
"뜨거운 물"
],
"scope": "human",
"cond": "any",
"effects": {
"health": -6,
"happiness": -3
},
"text": "뜨거운 물에 데어 치료를 받았다.",
"historyType": "human"
},
{
"id": 111,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "보험 사기 피해",
"keywords": [
"보험 사기"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -900,
"happiness": -8
},
"text": "보험 사기 피해를 입어 억울한 손해를 봤다.",
"historyType": "human"
},
{
"id": 112,
"category": "사고와 역경",
"categoryIcon": "⚠️",
"icon": "⚠️",
"name": "교통 체증 지옥",
"keywords": [
"교통 체증"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": -3
},
"text": "끝없는 교통 체증에 하루가 지쳐 버렸다.",
"historyType": "human"
},
{
"id": 113,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "노벨상 수상",
"keywords": [
"노벨상"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 40,
"wealth": 5000,
"happiness": 25,
"intel": 3
},
"text": "{name}이(가) 노벨상을 수상하며 세계적 명성을 얻었다!",
"historyType": "human"
},
{
"id": 114,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "올림픽 금메달",
"keywords": [
"올림픽 금메달",
"금메달"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 35,
"wealth": 3000,
"happiness": 25,
"health": 5
},
"text": "올림픽 금메달을 목에 걸며 국민의 영웅이 되었다!",
"historyType": "human"
},
{
"id": 115,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "올림픽 메달",
"keywords": [
"올림픽 메달",
"은메달",
"동메달"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 20,
"wealth": 1000,
"happiness": 18
},
"text": "올림픽에서 메달을 따내 명성을 떨쳤다.",
"historyType": "human"
},
{
"id": 116,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "대통령 표창",
"keywords": [
"대통령 표창",
"훈장"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 15,
"wealth": 500,
"happiness": 12
},
"text": "대통령 표창을 받아 공적을 인정받았다.",
"historyType": "human"
},
{
"id": 117,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "올해의 인물",
"keywords": [
"올해의 인물"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 25,
"wealth": 800,
"happiness": 15
},
"text": "올해의 인물로 선정되어 표지에 실렸다.",
"historyType": "human"
},
{
"id": 118,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "베스트셀러 작가",
"keywords": [
"베스트셀러"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 20,
"wealth": 2000,
"happiness": 15
},
"text": "책이 베스트셀러에 올라 작가로 명성을 얻었다.",
"historyType": "human"
},
{
"id": 119,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "세계 신기록",
"keywords": [
"세계 신기록",
"신기록"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 30,
"happiness": 20,
"health": 3
},
"text": "세계 신기록을 세우며 역사에 이름을 남겼다!",
"historyType": "human"
},
{
"id": 120,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "학술상 수상",
"keywords": [
"학술상",
"논문상"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 12,
"wealth": 600,
"intel": 3,
"happiness": 10
},
"text": "학술상을 받아 연구 성과를 인정받았다.",
"historyType": "human"
},
{
"id": 121,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "시민 훈장",
"keywords": [
"훈장",
"시민 훈장"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 10,
"happiness": 8
},
"text": "시민 훈장을 받아 지역의 존경을 한몸에 받았다.",
"historyType": "human"
},
{
"id": 122,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "인기 스타 데뷔",
"keywords": [
"스타 데뷔",
"연예인 데뷔"
],
"scope": "human",
"cond": "youth",
"effects": {
"fame": 15,
"wealth": 500,
"happiness": 12
},
"text": "무대에 데뷔해 인기 스타의 길을 걸었다.",
"historyType": "human"
},
{
"id": 123,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "명예 박사",
"keywords": [
"명예 박사"
],
"scope": "human",
"cond": "senior",
"effects": {
"fame": 12,
"intel": 2,
"happiness": 10
},
"text": "명예 박사 학위를 받아 학문적 업적을 인정받았다.",
"historyType": "human"
},
{
"id": 124,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "기네스 기록",
"keywords": [
"기네스"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 18,
"happiness": 12
},
"text": "기네스북에 올라 세계적으로 화제가 되었다.",
"historyType": "human"
},
{
"id": 125,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "모범 시민상",
"keywords": [
"모범 시민상",
"표창"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 8,
"happiness": 6
},
"text": "모범 시민상으로 표창을 받았다.",
"historyType": "human"
},
{
"id": 126,
"category": "명예와 성취",
"categoryIcon": "🏆",
"icon": "🏆",
"name": "명예의 전당",
"keywords": [
"명예의 전당"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 18,
"happiness": 12
},
"text": "명예의 전당에 이름을 올렸다.",
"historyType": "human"
},
{
"id": 127,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "세계 여행",
"keywords": [
"세계 여행",
"여행"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 15,
"wealth": -800,
"intel": 3
},
"text": "세계 곳곳을 여행하며 견문을 넓혔다.",
"historyType": "human"
},
{
"id": 128,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "콘서트 관람",
"keywords": [
"콘서트",
"공연"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 10,
"wealth": -150
},
"text": "좋아하는 가수의 콘서트에서 열광했다.",
"historyType": "human"
},
{
"id": 129,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "악기 연주",
"keywords": [
"악기",
"기타",
"피아노"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 8,
"fame": 2
},
"text": "악기를 배워 연주회 무대에 서기도 했다.",
"historyType": "human"
},
{
"id": 130,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "요리 대회 입상",
"keywords": [
"요리 대회",
"요리"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 5,
"happiness": 8,
"wealth": 300
},
"text": "요리 대회에서 입상해 상금을 받았다.",
"historyType": "human"
},
{
"id": 131,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "독서 삼매경",
"keywords": [
"독서",
"책 읽기"
],
"scope": "human",
"cond": "any",
"effects": {
"intel": 4,
"happiness": 5
},
"text": "책 속에 빠져들어 많은 지식을 얻었다.",
"historyType": "human"
},
{
"id": 132,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "영화 감독 데뷔",
"keywords": [
"영화 감독",
"영화제"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 8,
"wealth": 500,
"happiness": 10
},
"text": "영화제에서 작품을 선보이며 감독으로 데뷔했다.",
"historyType": "human"
},
{
"id": 133,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "사진 전시회",
"keywords": [
"사진전",
"전시회"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 4,
"happiness": 8,
"wealth": -200
},
"text": "사진 전시회를 열어 관객의 감탄을 받았다.",
"historyType": "human"
},
{
"id": 134,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "게임 대회",
"keywords": [
"게임 대회",
"이스포츠"
],
"scope": "human",
"cond": "youth",
"effects": {
"fame": 6,
"wealth": 400,
"happiness": 10
},
"text": "게임 대회에 참가해 상금을 획득했다.",
"historyType": "human"
},
{
"id": 135,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "등산",
"keywords": [
"등산"
],
"scope": "human",
"cond": "any",
"effects": {
"health": 5,
"happiness": 8
},
"text": "등산을 다녀와 상쾌한 기분을 느꼈다.",
"historyType": "human"
},
{
"id": 136,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "캠핑",
"keywords": [
"캠핑"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 10,
"wealth": -200,
"health": 3
},
"text": "자연 속에서 캠핑을 즐겼다.",
"historyType": "human"
},
{
"id": 137,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "수제품 판매",
"keywords": [
"수제품",
"플리마켓"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": 200,
"happiness": 6,
"fame": 2
},
"text": "플리마켓에서 수제품이 큰 인기를 끌었다.",
"historyType": "human"
},
{
"id": 138,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "팬클럽 결성",
"keywords": [
"팬클럽"
],
"scope": "human",
"cond": "youth",
"effects": {
"happiness": 8,
"fame": 3
},
"text": "덕질의 끝에 팬클럽을 직접 만들었다.",
"historyType": "human"
},
{
"id": 139,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "연극 관람",
"keywords": [
"연극",
"뮤지컬"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 7,
"wealth": -100,
"intel": 1
},
"text": "연극 무대를 보며 감동의 눈물을 흘렸다.",
"historyType": "human"
},
{
"id": 140,
"category": "취미와 문화",
"categoryIcon": "🎨",
"icon": "🎨",
"name": "정원 가꾸기",
"keywords": [
"정원 가꾸기",
"텃밭"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 6,
"health": 2,
"wealth": -100
},
"text": "정원을 가꾸며 마음의 여유를 찾았다.",
"historyType": "human"
},
{
"id": 141,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "시장 선거 출마",
"keywords": [
"선거 출마",
"시장 선거"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 10,
"wealth": -500,
"happiness": 5
},
"text": "시장 선거에 출마해 유세를 벌였다.",
"historyType": "human"
},
{
"id": 142,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "투표 참여",
"keywords": [
"투표"
],
"scope": "human",
"cond": "adult",
"effects": {
"happiness": 3,
"fame": 1,
"faith": 1
},
"text": "소중한 한 표를 행사하고 민주주의를 지켰다.",
"historyType": "human"
},
{
"id": 143,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "시위 참가",
"keywords": [
"시위",
"집회"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 4,
"happiness": 2,
"health": -2
},
"text": "거리 시위에 참가해 목소리를 높였다.",
"historyType": "human"
},
{
"id": 144,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "시민 표창",
"keywords": [
"시민 표창"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 8,
"happiness": 6
},
"text": "지역 사회에 기여해 시민 표창을 받았다.",
"historyType": "human"
},
{
"id": 145,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "공직 임용",
"keywords": [
"공직",
"공무원"
],
"scope": "human",
"cond": "adult",
"effects": {
"wealth": 400,
"fame": 4,
"happiness": 8
},
"text": "공직에 임용되어 사회에 봉사하게 되었다.",
"historyType": "human"
},
{
"id": 146,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "청원 성공",
"keywords": [
"청원"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 6,
"happiness": 6
},
"text": "국민 청원이 성공해 제도가 바뀌었다.",
"historyType": "human"
},
{
"id": 147,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "자원봉사 표창",
"keywords": [
"봉사 표창"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 5,
"happiness": 6
},
"text": "봉사 활동 공로를 인정받아 표창을 받았다.",
"historyType": "human"
},
{
"id": 148,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "언론 인터뷰",
"keywords": [
"인터뷰"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 6,
"happiness": 3
},
"text": "신문 인터뷰에 실려 세상에 이름이 알려졌다.",
"historyType": "human"
},
{
"id": 149,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "지역 이장 당선",
"keywords": [
"이장",
"통장"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 5,
"happiness": 5
},
"text": "이장으로 당선되어 마을을 이끌게 되었다.",
"historyType": "human"
},
{
"id": 150,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "정당 가입",
"keywords": [
"정당 가입"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 3,
"happiness": 2
},
"text": "정당에 가입해 정치 활동을 시작했다.",
"historyType": "human"
},
{
"id": 151,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "국회 청문회 출석",
"keywords": [
"청문회"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 8,
"happiness": -3
},
"text": "국회 청문회에 출석해 여론의 주목을 받았다.",
"historyType": "human"
},
{
"id": 152,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "토론회 참가",
"keywords": [
"토론회"
],
"scope": "human",
"cond": "any",
"effects": {
"intel": 2,
"fame": 4
},
"text": "공개 토론회에서 뛰어난 언변을 뽐냈다.",
"historyType": "human"
},
{
"id": 153,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "정책 자문",
"keywords": [
"정책 자문"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 5,
"wealth": 300,
"gdp": 0.1
},
"text": "정부의 정책 자문을 맡아 나라를 도왔다.",
"historyType": "human"
},
{
"id": 154,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "시민상 수상",
"keywords": [
"시민상"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 7,
"happiness": 8
},
"text": "시민상을 수상해 지역의 귀감이 되었다.",
"historyType": "human"
},
{
"id": 155,
"category": "사회와 정치",
"categoryIcon": "🏛",
"icon": "🏛",
"name": "지역 발전 공로",
"keywords": [
"지역 발전"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 6,
"gdp": 0.2,
"happiness": 6
},
"text": "지역 발전에 기여해 주민들의 박수를 받았다.",
"historyType": "human"
},
{
"id": 156,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "소매치기 피해",
"keywords": [
"소매치기"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -200,
"happiness": -8
},
"text": "소매치기를 당해 지갑을 잃었다.",
"historyType": "human"
},
{
"id": 157,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "누명",
"keywords": [
"누명"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": -10,
"happiness": -15
},
"text": "억울한 누명을 쓰고 억장이 무너졌다.",
"historyType": "human"
},
{
"id": 158,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "재판 승소",
"keywords": [
"재판 승소",
"승소"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": 800,
"fame": 3,
"happiness": 12
},
"text": "법정 다툼에서 승소해 억울함을 풀었다.",
"historyType": "human"
},
{
"id": 159,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "재판 패소",
"keywords": [
"패소",
"재판"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -700,
"happiness": -10
},
"text": "재판에서 패소해 손해배상을 물게 되었다.",
"historyType": "human"
},
{
"id": 160,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "벌금형",
"keywords": [
"벌금"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -500,
"fame": -4,
"happiness": -8
},
"text": "벌금형을 선고받아 재산과 명성에 타격을 입었다.",
"historyType": "human"
},
{
"id": 161,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "무죄 판결",
"keywords": [
"무죄"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 5,
"happiness": 15
},
"text": "무죄가 선고되어 누명을 벗고 자유를 찾았다.",
"historyType": "human"
},
{
"id": 162,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "증인 출석",
"keywords": [
"증인"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 2,
"happiness": -3
},
"text": "법정에 증인으로 출석해 진실을 증언했다.",
"historyType": "human"
},
{
"id": 163,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "명예훼손 소송",
"keywords": [
"명예훼손"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": -5,
"happiness": -8
},
"text": "명예훼손 소송에 휘말려 마음고생을 했다.",
"historyType": "human"
},
{
"id": 164,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "교통 범칙금",
"keywords": [
"범칙금",
"딱지"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -100,
"happiness": -3
},
"text": "교통법규 위반으로 범칙금을 냈다.",
"historyType": "human"
},
{
"id": 165,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "옥살이",
"keywords": [
"옥살이",
"수감"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": -15,
"happiness": -20,
"health": -5
},
"text": "잘못된 혐의로 옥살이를 하게 되었다.",
"historyType": "human"
},
{
"id": 166,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "사면",
"keywords": [
"사면"
],
"scope": "human",
"cond": "any",
"effects": {
"happiness": 18,
"fame": 2,
"faith": 2
},
"text": "사면을 받아 자유의 몸이 되었다.",
"historyType": "human"
},
{
"id": 167,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "법률 자문",
"keywords": [
"법률 자문",
"변호사"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": 300,
"intel": 2
},
"text": "법률 자문을 받아 복잡한 문제를 해결했다.",
"historyType": "human"
},
{
"id": 168,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "검찰 조사",
"keywords": [
"검찰 조사"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": -6,
"happiness": -10
},
"text": "검찰 조사를 받으며 힘든 시간을 보냈다.",
"historyType": "human"
},
{
"id": 169,
"category": "범죄와 법률",
"categoryIcon": "⚖️",
"icon": "⚖️",
"name": "배심원 참여",
"keywords": [
"배심원"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 2,
"happiness": 2
},
"text": "배심원으로 참여해 정의를 실현했다.",
"historyType": "human"
},
{
"id": 170,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "예배 참석",
"keywords": [
"예배",
"미사"
],
"scope": "human",
"cond": "any",
"effects": {
"faith": 2,
"happiness": 5
},
"text": "예배에 참석해 마음의 평화를 얻었다.",
"historyType": "human"
},
{
"id": 171,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "신의 계시 체험",
"keywords": [
"계시 체험",
"신의 목소리"
],
"scope": "human",
"cond": "any",
"effects": {
"faith": 5,
"fame": 3,
"happiness": 10
},
"text": "신의 계시를 직접 체험해 신앙이 깊어졌다.",
"historyType": "human"
},
{
"id": 172,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "기도 응답",
"keywords": [
"기도 응답"
],
"scope": "human",
"cond": "any",
"effects": {
"faith": 3,
"happiness": 8
},
"text": "오랜 기도가 응답받아 기적 같은 일이 일어났다.",
"historyType": "human"
},
{
"id": 173,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "성지 순례",
"keywords": [
"성지 순례",
"순례"
],
"scope": "human",
"cond": "any",
"effects": {
"faith": 4,
"wealth": -300,
"happiness": 8
},
"text": "성지를 순례하며 영혼이 정화되었다.",
"historyType": "human"
},
{
"id": 174,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "종교 개종",
"keywords": [
"개종",
"종교 바꾸"
],
"scope": "human",
"cond": "any",
"effects": {
"faith": 3,
"happiness": 4
},
"text": "새로운 종교로 개종해 신앙생활을 시작했다.",
"historyType": "human"
},
{
"id": 175,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "교리 논쟁",
"keywords": [
"교리 논쟁"
],
"scope": "human",
"cond": "any",
"effects": {
"intel": 2,
"fame": 2,
"happiness": -3
},
"text": "교리 논쟁에 휘말려 밤을 새웠다.",
"historyType": "human"
},
{
"id": 176,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "봉헌",
"keywords": [
"봉헌",
"헌금"
],
"scope": "human",
"cond": "any",
"effects": {
"wealth": -200,
"faith": 3,
"fame": 2
},
"text": "교단에 정성을 다해 봉헌했다.",
"historyType": "human"
},
{
"id": 177,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "성직자 임명",
"keywords": [
"성직자 임명",
"목사",
"신부"
],
"scope": "human",
"cond": "adult",
"effects": {
"fame": 8,
"faith": 4,
"happiness": 10
},
"text": "성직자로 임명되어 사제의 길을 걷게 되었다.",
"historyType": "human"
},
{
"id": 178,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "수행",
"keywords": [
"수행",
"묵언"
],
"scope": "human",
"cond": "any",
"effects": {
"faith": 4,
"health": 3,
"happiness": 8
},
"text": "묵언 수행을 통해 깨달음을 얻었다.",
"historyType": "human"
},
{
"id": 179,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "신앙 위기",
"keywords": [
"신앙 위기",
"믿음의 위기"
],
"scope": "human",
"cond": "any",
"effects": {
"faith": -3,
"happiness": -5,
"intel": 1
},
"text": "신앙에 의심이 생겨 밤잠을 설치며 고민했다.",
"historyType": "human"
},
{
"id": 180,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "은총 체험",
"keywords": [
"은총",
"축복 체험"
],
"scope": "human",
"cond": "any",
"effects": {
"faith": 4,
"happiness": 10,
"health": 3
},
"text": "신의 은총을 체험해 삶이 밝아졌다.",
"historyType": "human"
},
{
"id": 181,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "종교 자선 활동",
"keywords": [
"종교 자선"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 3,
"faith": 2,
"happiness": 6
},
"text": "교단의 자선 활동에 참여해 이웃을 도왔다.",
"historyType": "human"
},
{
"id": 182,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "기적 목격",
"keywords": [
"기적 목격",
"기적 체험"
],
"scope": "human",
"cond": "any",
"effects": {
"faith": 5,
"happiness": 12,
"fame": 2
},
"text": "기적을 눈앞에서 목격하고 신앙을 굳게 다졌다.",
"historyType": "human"
},
{
"id": 183,
"category": "종교와 영성",
"categoryIcon": "⛪",
"icon": "⛪",
"name": "교단 개혁 참여",
"keywords": [
"교단 개혁"
],
"scope": "human",
"cond": "any",
"effects": {
"fame": 4,
"faith": 2,
"happiness": 4
},
"text": "교단 개혁에 앞장서 새로운 바람을 일으켰다.",
"historyType": "human"
},
{
"id": 184,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "대형 화재",
"keywords": [
"도시 화재",
"대형 화재"
],
"scope": "city",
"cond": "any",
"effects": {
"safety": -15,
"gdp": -2,
"happiness": -8
},
"text": "도시에 대형 화재가 발생해 거리가 불길에 휩싸였다.",
"historyType": "city"
},
{
"id": 185,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "지진",
"keywords": [
"도시 지진"
],
"scope": "city",
"cond": "any",
"effects": {
"safety": -20,
"gdp": -3,
"happiness": -10
},
"text": "도시가 지진에 흔들리며 건물이 무너졌다.",
"historyType": "city"
},
{
"id": 186,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "홍수",
"keywords": [
"도시 홍수"
],
"scope": "city",
"cond": "any",
"effects": {
"safety": -15,
"gdp": -2,
"happiness": -8
},
"text": "도시가 물에 잠겨 큰 피해를 입었다.",
"historyType": "city"
},
{
"id": 187,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "태풍",
"keywords": [
"도시 태풍"
],
"scope": "city",
"cond": "any",
"effects": {
"safety": -15,
"gdp": -2,
"happiness": -8
},
"text": "태풍이 도시를 덮쳐 곳곳이 폐허가 되었다.",
"historyType": "city"
},
{
"id": 188,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "전염병 확산",
"keywords": [
"전염병 확산",
"감염병 확산"
],
"scope": "city",
"cond": "any",
"effects": {
"safety": -10,
"health": -8,
"happiness": -8
},
"text": "도시에 전염병이 퍼져 사람들이 공포에 떨었다.",
"historyType": "city"
},
{
"id": 189,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "폭발 사고",
"keywords": [
"폭발 사고"
],
"scope": "city",
"cond": "any",
"effects": {
"safety": -12,
"gdp": -1,
"happiness": -6
},
"text": "공장에서 폭발 사고가 나 큰 피해가 발생했다.",
"historyType": "city"
},
{
"id": 190,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "도시 축제",
"keywords": [
"도시 축제",
"축제"
],
"scope": "city",
"cond": "any",
"effects": {
"happiness": 10,
"fame": 3,
"gdp": 0.5
},
"text": "도시 전체가 축제에 취해 흥겨운 밤을 보냈다.",
"historyType": "city"
},
{
"id": 191,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "마라톤 대회 개최",
"keywords": [
"도시 마라톤"
],
"scope": "city",
"cond": "any",
"effects": {
"happiness": 6,
"fame": 4,
"gdp": 0.3
},
"text": "도시 마라톤 대회가 열려 시민들이 하나로 뭉쳤다.",
"historyType": "city"
},
{
"id": 192,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "신도시 개발",
"keywords": [
"신도시 개발",
"재개발"
],
"scope": "city",
"cond": "any",
"effects": {
"gdp": 1.5,
"happiness": 5,
"population": 2
},
"text": "신도시 개발이 시작되어 도시가 빠르게 성장했다.",
"historyType": "city"
},
{
"id": 193,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "교통망 개통",
"keywords": [
"지하철 개통",
"교통망"
],
"scope": "city",
"cond": "any",
"effects": {
"gdp": 0.8,
"happiness": 6,
"safety": 3
},
"text": "새 교통망이 개통되어 시민들의 이동이 편해졌다.",
"historyType": "city"
},
{
"id": 194,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "대규모 정전",
"keywords": [
"정전"
],
"scope": "city",
"cond": "any",
"effects": {
"happiness": -6,
"safety": -5,
"gdp": -0.5
},
"text": "도시 전체에 정전이 일어나 암흑에 빠졌다.",
"historyType": "city"
},
{
"id": 195,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "쓰레기 위기",
"keywords": [
"쓰레기 대란"
],
"scope": "city",
"cond": "any",
"effects": {
"safety": -5,
"happiness": -5
},
"text": "쓰레기 처리 문제로 도시가 몸살을 앓았다.",
"historyType": "city"
},
{
"id": 196,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "수도 이전",
"keywords": [
"수도 이전"
],
"scope": "city",
"cond": "any",
"effects": {
"gdp": 0.5,
"fame": 5,
"happiness": 4
},
"text": "새 수도로 도시가 지정되어 발전이 기대된다.",
"historyType": "city"
},
{
"id": 197,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "도시 재난 훈련",
"keywords": [
"재난 훈련"
],
"scope": "city",
"cond": "any",
"effects": {
"safety": 6,
"happiness": 2
},
"text": "도시 재난 대피 훈련으로 안전 의식이 높아졌다.",
"historyType": "city"
},
{
"id": 198,
"category": "도시와 재난",
"categoryIcon": "🌪️",
"icon": "🌪️",
"name": "도시 미관 정비",
"keywords": [
"도시 미관",
"거리 정비"
],
"scope": "city",
"cond": "any",
"effects": {
"happiness": 5,
"safety": 3,
"fame": 2
},
"text": "거리 정비로 도시가 한결 깨끗하고 아름다워졌다.",
"historyType": "city"
},
{
"id": 199,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "올림픽 개최",
"keywords": [
"올림픽 개최",
"올림픽"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": 1.5,
"fame": 15,
"happiness": 12
},
"text": "세계가 한자리에 모여 올림픽을 개최했다!",
"historyType": "world"
},
{
"id": 200,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "월드컵 개최",
"keywords": [
"월드컵"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": 1.2,
"fame": 12,
"happiness": 12
},
"text": "월드컵이 열려 세계가 열광했다!",
"historyType": "world"
},
{
"id": 201,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "세계 경제 대공황",
"keywords": [
"대공황",
"세계 경제 대공황",
"경제 대공황"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": -18,
"happiness": -15,
"wealth": -1000
},
"text": "세계 경제 대공황이 덮쳐 모든 나라가 깊은 침체에 빠졌다.",
"historyType": "world"
},
{
"id": 202,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "세계 경제 호황",
"keywords": [
"경제 호황",
"호황"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": 8,
"happiness": 10,
"wealth": 500
},
"text": "세계 경제가 호황을 맞아 곳곳에 활기가 돌았다.",
"historyType": "world"
},
{
"id": 203,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "쿠데타",
"keywords": [
"쿠데타"
],
"scope": "country",
"cond": "any",
"effects": {
"stability": -25,
"gdp": -5,
"fame": 5
},
"text": "한 나라에서 쿠데타가 일어나 정권이 뒤집혔다.",
"historyType": "world"
},
{
"id": 204,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "세계 대전",
"keywords": [
"세계 대전"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": -10,
"happiness": -15,
"stability": -10
},
"text": "세계 대전이 발발해 지구가 전쟁의 화염에 휩싸였다.",
"historyType": "world"
},
{
"id": 205,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "팬데믹",
"keywords": [
"팬데믹",
"대유행"
],
"scope": "world",
"cond": "any",
"effects": {
"health": -8,
"gdp": -6,
"happiness": -10
},
"text": "세계적 감염병 대유행으로 모두가 집에 갇혔다.",
"historyType": "world"
},
{
"id": 206,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "세계 평화 협정",
"keywords": [
"세계 평화 협정"
],
"scope": "world",
"cond": "any",
"effects": {
"happiness": 15,
"stability": 8,
"gdp": 2
},
"text": "세계 평화 협정이 체결되어 지구에 평화가 찾아왔다.",
"historyType": "world"
},
{
"id": 207,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "달 착륙",
"keywords": [
"달 착륙"
],
"scope": "world",
"cond": "any",
"effects": {
"fame": 15,
"happiness": 15,
"science": 2
},
"text": "인류가 달에 발을 디디며 우주 시대를 열었다!",
"historyType": "world"
},
{
"id": 208,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "화성 탐사",
"keywords": [
"화성 탐사"
],
"scope": "world",
"cond": "any",
"effects": {
"fame": 12,
"happiness": 12,
"science": 2
},
"text": "화성 탐사선이 붉은 별에 도착해 인류의 꿈이 커졌다.",
"historyType": "world"
},
{
"id": 209,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "세계 기아 종식",
"keywords": [
"기아 종식"
],
"scope": "world",
"cond": "any",
"effects": {
"happiness": 15,
"health": 8,
"gdp": 2
},
"text": "과학과 나눔의 힘으로 세계 기아가 종식되었다.",
"historyType": "world"
},
{
"id": 210,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "세계 박람회",
"keywords": [
"박람회",
"엑스포"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": 1.5,
"fame": 10,
"science": 1
},
"text": "세계 박람회가 열려 각국의 기술과 문화가 선보였다.",
"historyType": "world"
},
{
"id": 211,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "국제 연합 결성",
"keywords": [
"국제 연합",
"유엔"
],
"scope": "world",
"cond": "any",
"effects": {
"stability": 6,
"happiness": 6,
"gdp": 1
},
"text": "세계 각국이 국제 연합을 결성해 협력을 약속했다.",
"historyType": "world"
},
{
"id": 212,
"category": "국가와 세계",
"categoryIcon": "🌍",
"icon": "🌍",
"name": "기상이변",
"keywords": [
"기상이변",
"이상기후"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": -3,
"happiness": -8,
"health": -3
},
"text": "이상기후가 전 세계를 강타해 날씨가 뒤죽박죽이 되었다.",
"historyType": "world"
},
{
"id": 213,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "신약 개발",
"keywords": [
"신약 개발",
"신약"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 2,
"health": 6,
"fame": 6
},
"text": "새로운 신약이 개발되어 난치병을 치료할 길이 열렸다.",
"historyType": "world"
},
{
"id": 214,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "화성 기지 건설",
"keywords": [
"화성 기지"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 3,
"gdp": 1,
"fame": 10
},
"text": "화성에 기지가 건설되어 우주 이주가 시작되었다.",
"historyType": "world"
},
{
"id": 215,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "인공지능 혁명",
"keywords": [
"인공지능 혁명",
"AI 혁명"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 4,
"gdp": 2,
"happiness": 4
},
"text": "인공지능이 세상을 뒤바꿀 혁명을 일으켰다.",
"historyType": "world"
},
{
"id": 216,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "양자컴퓨터 개발",
"keywords": [
"양자컴퓨터"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 3,
"gdp": 1.5,
"fame": 6
},
"text": "양자컴퓨터가 개발되어 계산의 한계가 깨졌다.",
"historyType": "world"
},
{
"id": 217,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "핵융합 성공",
"keywords": [
"핵융합"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 4,
"gdp": 2,
"happiness": 8
},
"text": "핵융합 발전에 성공해 인류가 무한 에너지를 얻었다!",
"historyType": "world"
},
{
"id": 218,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "우주 엘리베이터",
"keywords": [
"우주 엘리베이터"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 3,
"gdp": 1,
"fame": 12
},
"text": "우주 엘리베이터가 완성되어 하늘로 길이 열렸다.",
"historyType": "world"
},
{
"id": 219,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "유전자 가위 개발",
"keywords": [
"유전자 가위"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 3,
"health": 6,
"happiness": 4
},
"text": "유전자 가위 기술로 유전병을 고칠 수 있게 되었다.",
"historyType": "world"
},
{
"id": 220,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "신소재 발견",
"keywords": [
"신소재 발견"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 2,
"gdp": 1
},
"text": "신소재가 발견되어 산업 전반이 바뀌었다.",
"historyType": "world"
},
{
"id": 221,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "암호 해독",
"keywords": [
"암호 해독"
],
"scope": "world",
"cond": "any",
"effects": {
"intel": 2,
"fame": 4,
"science": 1
},
"text": "고대의 암호가 해독되어 역사가 다시 쓰였다.",
"historyType": "world"
},
{
"id": 222,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "우주 망원경",
"keywords": [
"우주 망원경"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 2,
"fame": 6,
"happiness": 5
},
"text": "우주 망원경이 먼 은하의 모습을 비춰냈다.",
"historyType": "world"
},
{
"id": 223,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "뇌과학 혁명",
"keywords": [
"뇌과학"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 2,
"health": 4,
"happiness": 4
},
"text": "뇌과학의 혁명으로 인간 정신의 비밀이 풀렸다.",
"historyType": "world"
},
{
"id": 224,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "청정 에너지 전환",
"keywords": [
"청정 에너지"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 2,
"health": 5,
"happiness": 6
},
"text": "청정 에너지로의 전환이 이뤄져 하늘이 맑아졌다.",
"historyType": "world"
},
{
"id": 225,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "신종 공룡 화석",
"keywords": [
"공룡 화석"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 2,
"fame": 5,
"happiness": 4
},
"text": "신종 공룡 화석이 발굴되어 고생물학이 들썩였다.",
"historyType": "world"
},
{
"id": 226,
"category": "과학과 발견",
"categoryIcon": "🔬",
"icon": "🔬",
"name": "자율주행 상용화",
"keywords": [
"자율주행"
],
"scope": "world",
"cond": "any",
"effects": {
"science": 2,
"gdp": 1,
"safety": 5
},
"text": "자율주행차가 상용화되어 사고가 크게 줄었다.",
"historyType": "world"
},
{
"id": 227,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "대풍년",
"keywords": [
"대풍년",
"풍년"
],
"scope": "world",
"cond": "any",
"effects": {
"happiness": 8,
"gdp": 1,
"health": 3
},
"text": "대풍년이 들어 곳간이 가득 찼다.",
"historyType": "world"
},
{
"id": 228,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "대가뭄",
"keywords": [
"대가뭄"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": -3,
"health": -4,
"happiness": -8
},
"text": "대가뭄이 전 세계를 덮쳐 농작물이 말랐다.",
"historyType": "world"
},
{
"id": 229,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "대홍수",
"keywords": [
"대홍수"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": -3,
"health": -4,
"happiness": -8
},
"text": "대홍수로 대륙 곳곳이 물에 잠겼다.",
"historyType": "world"
},
{
"id": 230,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "메뚜기 떼",
"keywords": [
"메뚜기 떼",
"메뚜기"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": -2,
"happiness": -6
},
"text": "메뚜기 떼가 하늘을 덮쳐 농작물을 갈아먹었다.",
"historyType": "world"
},
{
"id": 231,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "오로라 대방출",
"keywords": [
"오로라 대방출"
],
"scope": "world",
"cond": "any",
"effects": {
"happiness": 10,
"faith": 2,
"fame": 3
},
"text": "하늘에 장대한 오로라가 펼쳐져 모두가 탄성을 질렀다.",
"historyType": "world"
},
{
"id": 232,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "신비한 꽃나무 개화",
"keywords": [
"꽃나무 개화"
],
"scope": "world",
"cond": "any",
"effects": {
"happiness": 8,
"faith": 1
},
"text": "세상에 없던 꽃나무가 만개해 도시가 향기로 가득했다.",
"historyType": "world"
},
{
"id": 233,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "산림 대화재",
"keywords": [
"산림 대화재",
"산불"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": -2,
"health": -4,
"happiness": -8
},
"text": "산림 대화재로 하늘까지 검게 물들었다.",
"historyType": "world"
},
{
"id": 234,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "해양 생태계 회복",
"keywords": [
"해양 생태계 회복"
],
"scope": "world",
"cond": "any",
"effects": {
"happiness": 6,
"gdp": 1,
"health": 2
},
"text": "해양 생태계가 회복되어 바다가 생기를 되찾았다.",
"historyType": "world"
},
{
"id": 235,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "멸종 위기종 구조",
"keywords": [
"멸종 위기종 구조"
],
"scope": "world",
"cond": "any",
"effects": {
"happiness": 6,
"fame": 3,
"faith": 1
},
"text": "멸종 위기종을 구조해 생명의 소중함을 되새겼다.",
"historyType": "world"
},
{
"id": 236,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "수해 복구",
"keywords": [
"수해 복구"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": 0.5,
"happiness": 5,
"safety": 4
},
"text": "수해 복구가 완료되어 피해 지역이 다시 일어섰다.",
"historyType": "world"
},
{
"id": 237,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "숲 조성 사업",
"keywords": [
"숲 조성"
],
"scope": "world",
"cond": "any",
"effects": {
"happiness": 6,
"health": 3,
"gdp": 0.5
},
"text": "대규모 숲 조성 사업으로 도시가 푸르러졌다.",
"historyType": "world"
},
{
"id": 238,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "기적의 비",
"keywords": [
"기적의 비"
],
"scope": "world",
"cond": "any",
"effects": {
"happiness": 8,
"health": 3,
"faith": 2
},
"text": "한동안 가물던 하늘에서 기적의 비가 내렸다.",
"historyType": "world"
},
{
"id": 239,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "환경 정화 대성공",
"keywords": [
"환경 정화"
],
"scope": "world",
"cond": "any",
"effects": {
"health": 4,
"happiness": 6,
"gdp": 0.5
},
"text": "대대적인 환경 정화로 강과 하늘이 맑아졌다.",
"historyType": "world"
},
{
"id": 240,
"category": "자연과 환경",
"categoryIcon": "🌱",
"icon": "🌱",
"name": "지진 해일",
"keywords": [
"지진 해일"
],
"scope": "world",
"cond": "any",
"effects": {
"gdp": -3,
"health": -5,
"happiness": -10
},
"text": "지진 해일이 해안을 덮쳐 큰 피해가 났다.",
"historyType": "world"
}
];

export const LIFE_EVENTS_BY_CATEGORY = {};
export const LIFE_EVENT_MAP = {};
for (const ev of LIFE_EVENTS) {
  (LIFE_EVENTS_BY_CATEGORY[ev.category] = LIFE_EVENTS_BY_CATEGORY[ev.category] || []).push(ev);
  LIFE_EVENT_MAP[ev.id] = ev;
}

export function conditionOk(ev, human) {
  if (!ev || !human) return false;
  const c = ev.cond || 'any';
  if (c === 'any') return true;
  if (c === 'adult') return human.age >= 20 && human.age < 70;
  if (c === 'senior') return human.age >= 60;
  if (c === 'youth') return human.age <= 25;
  if (c === 'student') return human.job === '학생' || (human.age >= 7 && human.age <= 25);
  if (c === 'leader') return !!human.isLeader;
  if (c === 'rich') return (human.wealth || 0) >= 50000;
  if (c === 'poor') return (human.wealth || 0) < 2000;
  if (c.startsWith('job:')) return human.job === c.slice(4);
  return true;
}

function recomputeFaithInline(world) {
  if (!world.religion) return;
  let popSum = 0; let devSum = 0;
  for (const c of world.countries || []) { const p = c.population || 0; popSum += p; devSum += p * (c.devotion || 0); }
  world.religion.faith = popSum > 0 ? round(devSum / popSum, 1) : 0;
}

function boostScience(world, amount) {
  const s = world.science;
  if (!s || !s.fields || !amount) return;
  const ids = Object.keys(s.fields);
  if (!ids.length) return;
  const per = amount / 2;
  for (let i = 0; i < 2; i++) {
    const f = s.fields[ids[Math.floor(rand(world) * ids.length)]];
    if (f) f.level = round(clamp((f.level || 0) + per, 0, 100), 2);
  }
  s.avgLevel = computeAverageLevel(s);
}

/* 사건 적용 — 대상(인간/도시/국가/세계)에 실제 수치 효과를 반영하고 기억·역사에 기록 */
export function applyLifeEvent(world, ev, target = {}) {
  if (!ev) return { ok: false, message: '알 수 없는 사건입니다' };
  let human = target.human || null;
  let city = target.city || null;
  let country = target.country || null;
  const alive = (world.humans || []).filter((h) => h.alive);
  if (ev.scope === 'human') {
    if (!human) human = alive[Math.floor(rand(world) * Math.max(1, alive.length))] || null;
    if (!human) return { ok: false, message: '대상 인간이 없습니다' };
    if (!city) city = (world.cities || []).find((c) => c.id === human.cityId) || null;
    if (!country && human.countryId) country = (world.countries || []).find((c) => c.id === human.countryId) || null;
    if (!country && city && city.countryId) country = (world.countries || []).find((c) => c.id === city.countryId) || null;
  } else if (ev.scope === 'city') {
    if (!city) { const list = world.cities || []; city = list[Math.floor(rand(world) * Math.max(1, list.length))] || null; }
    if (!city) return { ok: false, message: '대상 도시가 없습니다' };
    if (!country && city.countryId) country = (world.countries || []).find((c) => c.id === city.countryId) || null;
  } else if (ev.scope === 'country') {
    if (!country) { const list = world.countries || []; country = list[Math.floor(rand(world) * Math.max(1, list.length))] || null; }
    if (!country) return { ok: false, message: '대상 국가가 없습니다' };
    if (!city) city = (world.cities || []).find((c) => c.countryId === country.id) || null;
  }
  const fx = ev.effects || {};
  const year = secondsToParts(world.clock.totalSeconds).year;

  if (ev.name === '쿠데타' && country) {
    const govs = ['democracy', 'republic', 'monarchy', 'dictatorship', 'theocracy'].filter((g) => g !== country.government);
    country.government = govs[Math.floor(rand(world) * govs.length)];
  }

  const humansAffected = [];
  if (human) humansAffected.push(human);
  else if (ev.scope === 'city' && city) humansAffected.push(...alive.filter((h) => h.cityId === city.id).slice(0, 8));
  else if (ev.scope === 'country' && country) humansAffected.push(...alive.filter((h) => h.countryId === country.id).slice(0, 10));
  else if (ev.scope === 'world') humansAffected.push(...alive.slice(0, 30));

  for (const h of humansAffected) {
    if (fx.wealth) h.wealth = Math.max(0, Math.round((h.wealth || 0) + fx.wealth));
    if (fx.health) h.health = clamp(round((h.health || 50) + fx.health, 1), 1, 100);
    if (fx.happiness) h.mood = clamp(Math.round((h.mood || 50) + fx.happiness), 0, 100);
    if (fx.fame) h.fame = Math.max(0, Math.round((h.fame || 0) + fx.fame));
    if (fx.intel) h.intelligence = clamp(Math.round((h.intelligence || 50) + fx.intel), 1, 100);
  }

  if (city && (fx.safety || fx.population)) {
    if (fx.safety) city.crime = clamp(round((city.crime || 0) - fx.safety, 1), 0, 100);
    if (fx.population) city.population = Math.max(500, Math.round((city.population || 0) * (1 + fx.population / 100)));
  }

  const countriesAffected = country ? [country] : (ev.scope === 'world' ? (world.countries || []) : []);
  for (const c of countriesAffected) {
    if (fx.faith) c.devotion = clamp(round((c.devotion || 40) + fx.faith, 1), 2, 99);
    if (fx.gdp) { c.economy.gdp = round(Math.max(1, c.economy.gdp * (1 + fx.gdp / 100)), 2); c.economy.gdpPerCapita = Math.round((c.economy.gdp * 1e9) / Math.max(1, c.population)); }
    if (fx.stability) c.stability = clamp(round((c.stability || 50) + fx.stability, 1), 1, 100);
    if (fx.population) c.population = Math.max(1000, Math.round((c.population || 0) * (1 + fx.population / 100)));
  }
  if (fx.faith) recomputeFaithInline(world);
  if (fx.science) boostScience(world, fx.science);

  const vars = {
    name: human ? human.name : (city ? city.name : (country ? country.name : '세계')),
    city: city ? city.name : '도시', country: country ? country.name : (ev.scope === 'world' ? '전 세계' : '국가')
  };
  const text = String(ev.text || ev.name).replace(/\{name\}/g, vars.name).replace(/\{city\}/g, vars.city).replace(/\{country\}/g, vars.country);

  if (human) {
    if (!human.memories) human.memories = [];
    human.memories.push({ year, text });
    if (human.memories.length > 24) human.memories.shift();
    if (!human.lifeEvents) human.lifeEvents = [];
    human.lifeEvents.push({ year, id: ev.id, name: ev.name, icon: ev.icon, category: ev.category, text });
    if (human.lifeEvents.length > 60) human.lifeEvents.shift();
    human.action = ev.name;
  }

  const importance = ev.scope === 'world' ? 4 : ev.scope === 'human' ? 2 : 3;
  logEvent(world, {
    type: ev.historyType || 'human',
    title: `${ev.icon || ''} ${ev.name}${human ? ' — ' + human.name : (city ? ' — ' + city.name : '')}`.trim(),
    text,
    cityId: city ? city.id : null,
    countryId: country ? country.id : null,
    humanId: human ? human.id : null,
    place: human ? (city ? city.name : human.name) : (city ? city.name : (country ? country.name : '전 세계')),
    importance
  });
  world.stats.lifeEvents = (world.stats.lifeEvents || 0) + 1;

  return {
    ok: true, event: ev, message: `${ev.icon || '📘'} ${ev.name}: ${text}`, text,
    human: human || null, city: city || null, country: country || null,
    select: human ? { kind: 'human', id: human.id } : city ? { kind: 'city', id: city.id } : country ? { kind: 'country', id: country.id } : null
  };
}

/* 자동 발생: 인물 1명에게 조건에 맞는 인생 사건 1건 */
export function rollHumanLifeEvent(world, human) {
  if (!human || !human.alive) return null;
  const pool = LIFE_EVENTS.filter((e) => e.scope === 'human' && conditionOk(e, human));
  if (!pool.length) return null;
  const ev = pool[Math.floor(rand(world) * pool.length)];
  return applyLifeEvent(world, ev, { human });
}

/* 자동 발생: 도시·국가·세계 단위 사건 1건 */
export function rollWorldLifeEvent(world) {
  const pool = LIFE_EVENTS.filter((e) => e.scope !== 'human');
  if (!pool.length) return null;
  const ev = pool[Math.floor(rand(world) * pool.length)];
  return applyLifeEvent(world, ev, {});
}

/* 채팅 명령 → 사건 매칭 (이름 또는 키워드가 문장에 포함되면 매칭, 긴 것 우선) */
export function findLifeEvent(text) {
  const q = String(text || '').trim();
  if (!q) return null;
  let best = null; let bestScore = 0;
  for (const ev of LIFE_EVENTS) {
    let score = 0;
    if (q.includes(ev.name)) score = Math.max(score, ev.name.length + 3);
    for (const kw of ev.keywords || []) {
      if (kw && kw.length >= 2 && q.includes(kw)) score = Math.max(score, kw.length);
    }
    if (score > bestScore) { bestScore = score; best = ev; }
  }
  return best ? { event: best, score: bestScore } : null;
}

export function searchLifeEvents(query, limit = 40) {
  const q = String(query || '').trim();
  if (!q) return LIFE_EVENTS.slice(0, limit);
  const out = LIFE_EVENTS.filter((ev) => ev.name.includes(q) || ev.category.includes(q) || (ev.keywords || []).some((k) => k.includes(q)));
  return out.slice(0, limit);
}
