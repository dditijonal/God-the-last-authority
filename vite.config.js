/*
 * Vite 설정 (선택 사항)
 * - 이 프로젝트는 빌드 없이 정적 서버 / GitHub Pages에서 바로 실행되는 순수 ES Module 구조입니다.
 * - `npm install && npm run dev` 로 Vite 개발 서버를 쓰고 싶을 때만 사용됩니다.
 * - base: './' → GitHub Pages 하위 경로(github.io/저장소명/)에서도 에셋이 깨지지 않습니다.
 */
export default {
  base: './',
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2020',
    sourcemap: false
  }
};
