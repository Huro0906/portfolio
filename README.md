# DevOps 포트폴리오

Hugo로 만든 포트폴리오 사이트입니다. 테마는 이 저장소의 `layouts/` 와 `assets/` 에 직접 들어 있습니다.

## 로컬에서 보기

```bash
hugo server
```

http://localhost:1313/ 에서 확인합니다. 배포 주소(`/portfolio/`)는 GitHub Actions가 빌드할 때 `--baseURL` 로 넣습니다. 본문을 고치면 바로 다시 그려집니다.

## 구성

| 경로 | 내용 |
|---|---|
| `hugo.toml` | 이름, 한 줄 소개, GitHub·블로그·메일 링크 |
| `content/_index.md` | 홈 첫 화면의 소개 문단 |
| `content/projects/<이름>/index.md` | 프로젝트 본문. 그림은 같은 폴더에 둡니다 |
| `layouts/` | 홈, 프로젝트 페이지, 카드, 머리글·바닥글 |
| `assets/css/main.css` | 디자인 전체. 색은 맨 위 `:root` 토큰에서 바꿉니다 |

## 프로젝트 페이지 쓰는 법

머리말(front matter)에 적은 값은 레이아웃이 그립니다.

| 키 | 화면에 나오는 곳 |
|---|---|
| `title`, `project`, `summary` | 프로젝트 제목, 홈 카드 |
| `period`, `team`, `role`, `repo` | 제목 아래 정보 칸 |
| `stack` | 기술 태그 |
| `metrics` (`value`, `label`) | 큰 숫자 카드. 홈 카드에는 앞의 3개만 나옵니다 |
| `flow` (`id`, `title`, `bridge`) | "이야기의 흐름" 단계 목록. `id` 는 본문 제목의 `{#id}` 와 맞춥니다 |
| `weight` | 홈에서 프로젝트 순서 (작을수록 앞) |

본문에서 쓰는 표기는 다음과 같습니다.

- 단락 머리표: `#### 문제`, `#### 판단 {.decision}`, `#### 결과 {.result}`
- 그림: `![대체 텍스트](파일.png "캡션")`. 1600px보다 크면 줄여서 WebP로 바꿉니다.
- 장애 기록 카드: `{{</* incident title="제목" */>}} … {{</* /incident */>}}`
- 번호 단계: `{{</* steps */>}} 1. … {{</* /steps */>}}`
- 짧은 메모: `{{</* note */>}} … {{</* /note */>}}`
- 접는 영역: `<details><summary>제목</summary> … </details>`

## 배포

`main` 에 push하면 `.github/workflows/pages.yml` 이 사이트를 빌드해서 GitHub Pages에 올립니다. 저장소 설정의 **Settings → Pages → Source** 를 **GitHub Actions** 로 바꿔야 합니다. 저장소 이름이 `portfolio` 이면 주소는 `https://huro0906.github.io/portfolio/` 입니다.
