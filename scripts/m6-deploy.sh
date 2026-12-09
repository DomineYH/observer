#!/bin/sh
# M6-H1 안내 (#258 §2–3, docs/deploy.md): the owner's first private deploy, one step at a time.
# It opens the page, says what to do there and checks the shape of what is pasted. It creates nothing, and no key
# leaves this shell: keys are pasted into the dashboards by hand, and deploy:check gets them as its environment only.
#   sh scripts/m6-deploy.sh [N]   start at step N (a run cut short starts again where it stopped)
#   M6_DEPLOY_DRY=1               print the commands and pages instead of running and opening them
set -eu

# Supabase CLI through npx only, never a dependency (#258 §3). Major version pinned; see docs/deploy.md to pin a release.
SUPABASE_CLI=supabase@2
TOTAL=9
FROM=${1:-1}
N=0
DRY=${M6_DEPLOY_DRY:-}

stage() {
  N=$((N + 1))
  [ "$N" -ge "$FROM" ] || return 1
  printf '\n\033[1m▸ %s/%s · %s\033[0m\n' "$N" "$TOTAL" "$1"
}
say() { printf '  %s\n' "$1"; }
fail() { printf '  ✗ %s\n' "$1" >&2; exit 1; }
pause() {
  printf '  %s [Enter] ' "${1:-했으면}"
  read -r _ || fail '입력이 끝났다'
}
run() {
  printf '  $ %s\n' "$*"
  [ -n "$DRY" ] || "$@"
}
open_url() {
  printf '  ↗ %s\n' "$1"
  [ -n "$DRY" ] && return 0
  for o in wslview explorer.exe xdg-open open; do
    command -v "$o" >/dev/null 2>&1 && { "$o" "$1" >/dev/null 2>&1 || true; return 0; }
  done
}

# shape KIND VALUE: the form of a pasted value, never its truth.
shape() {
  case $2 in *[!A-Za-z0-9_.:/-]*) return 1 ;; esac
  case $1 in
    publishable) case $2 in sb_publishable_?*) ;; *) return 1 ;; esac ;;
    secret) case $2 in sb_secret_?*) ;; *) return 1 ;; esac ;;
    supabase_url) case $2 in https://*.supabase.co) ;; *) return 1 ;; esac
      case ${2#https://} in *[!a-z0-9]*.supabase.co | .supabase.co) return 1 ;; esac ;;
    https_url) case $2 in https://?*) ;; *) return 1 ;; esac
      host=${2#https://}
      case ${host%/} in '' | *[!A-Za-z0-9.-]* | .* | *.) return 1 ;; esac ;;
    token) [ "${#2}" -ge 16 ] || return 1
      case $2 in *[!A-Za-z0-9_-]*) return 1 ;; esac ;;
    *) return 1 ;;
  esac
}

# need VAR KIND PROMPT [hidden]: asks until the value has the shape; a value already in the environment is kept.
need() {
  eval "v=\${$1:-}"
  while ! shape "$2" "$v"; do
    [ -z "$v" ] || say "꼴이 맞지 않다 ($2). 다시 붙여 넣을 것"
    printf '  %s ' "$3"
    if [ -n "${4:-}" ] && [ -t 0 ]; then
      # Ctrl-C or a failed read must not leave the terminal silent.
      trap 'stty echo' EXIT
      trap 'exit 130' INT
      stty -echo; read -r v || fail '입력이 끝났다'; stty echo; printf '\n'
    else
      read -r v || fail '입력이 끝났다'
    fi
  done
  eval "$1=\$v"
}

printf '\033[1mM6-H1: 첫 비공개 배포 (%s단계)\033[0m\n' "$TOTAL"
say '브라우저는 소유자가 움직인다. 이 안내는 순서를 보이고 붙여 넣은 값의 꼴만 본다.'
say '키는 어디에도 저장하지 않는다. Ctrl-C로 멈추고 sh scripts/m6-deploy.sh <단계>로 다시 시작한다.'

if stage 'Supabase: 가입과 프로젝트'; then
  open_url 'https://supabase.com/dashboard/new'
  say '가입 → New project: 지역 Seoul (ap-northeast-2), 요금제 Free.'
  say 'DB 비밀번호는 비밀번호 관리자에만 둔다(4단계의 CLI가 묻는다).'
  pause
fi

if stage 'Supabase: 익명 로그인 켜기'; then
  open_url 'https://supabase.com/dashboard/project/_/auth/providers'
  say 'Authentication → Sign In / Providers → Allow anonymous sign-ins 켜기. CAPTCHA는 끈 채로 둔다.'
  pause
fi

if stage 'Supabase: 주소와 API 키 둘'; then
  open_url 'https://supabase.com/dashboard/project/_/settings/api-keys'
  say 'Project Settings → API Keys. 값은 꼴만 보고 버린다. 7단계에서 Vercel에 직접 붙여 넣는다.'
  need SUPABASE_URL supabase_url 'Project URL (https://<ref>.supabase.co):'
  need SUPABASE_PUBLISHABLE_KEY publishable 'Publishable key (sb_publishable_…):'
  need secret_key secret 'Secret key (sb_secret_…, 보이지 않음):' hidden
  secret_key=''
  say '✓ 꼴이 맞다'
fi

if stage '마이그레이션 올리기 (main에서, 병합 뒤)'; then
  need SUPABASE_URL supabase_url 'Project URL (https://<ref>.supabase.co):'
  ref=${SUPABASE_URL#https://}
  ref=${ref%.supabase.co}
  [ "$(git rev-parse --abbrev-ref HEAD)" = main ] || fail 'main 가지에서 돌릴 것'
  [ -z "$(git status --porcelain)" ] || fail '작업 트리가 깨끗하지 않다'
  run git fetch origin main
  [ -n "$DRY" ] || [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || fail 'origin/main과 같지 않다: git pull 뒤 다시'
  run npx "$SUPABASE_CLI" login
  run npx "$SUPABASE_CLI" link --project-ref "$ref"
  say "supabase/migrations의 파일을 $ref 프로젝트에 올린다. 되돌리는 길은 고치는 마이그레이션뿐이다."
  pause '올리려면'
  run npx "$SUPABASE_CLI" db push
fi

if stage 'Vercel: 가입과 프로젝트 가져오기'; then
  open_url 'https://vercel.com/new'
  say 'GitHub 계정으로 가입(Hobby) → 비공개 저장소 observer를 Import. 설정은 그대로(vercel.json이 정한다).'
  say '첫 배포가 바로 돈다. 아직 Supabase 변수가 없으므로 mock으로 뜬다.'
  pause
fi

if stage 'Vercel: 배포 보호 켜기 (변수보다 먼저)'; then
  open_url 'https://vercel.com/dashboard'
  say '프로젝트 → Settings → Deployment Protection → Vercel Authentication 켜기 → All Deployments → Save.'
  pause
  need OBSERVER_DEPLOY_URL https_url '운영 주소 (https://….vercel.app):'
  if [ -z "$DRY" ]; then
    # docs/deploy.md §4's rule, as tests/deploy/verdicts.ts `locked`: 401·403, or a 3xx to vercel.com or its subdomains.
    seen=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "$OBSERVER_DEPLOY_URL" || echo 000)
    code=${seen%% *}
    host=${seen#* }; host=${host#*://}; host=${host%%[/?#]*}; host=${host##*@}; host=${host%%:*}
    case $code:$host in
      401:* | 403:* | 3??:vercel.com | 3??:*.vercel.com) say "✓ 토큰 없이 $code: 잠겼다" ;;
      *) fail "토큰 없이 $code${host:+ → $host}: 아직 열려 있다. 보호를 켠 뒤 다시(6단계)" ;;
    esac
  fi
fi

if stage 'Vercel: 환경 변수 넣기'; then
  say 'Settings → Environment Variables에 직접 붙여 넣는다(Vercel CLI를 쓰지 않는다):'
  say '  VITE_OBSERVER_BACKEND=real          Production · Preview'
  say '  VITE_SUPABASE_URL                   Production'
  say '  VITE_SUPABASE_PUBLISHABLE_KEY       Production'
  say '  SUPABASE_URL                        Production'
  say '  SUPABASE_SECRET_KEY                 Production · Sensitive'
  pause
fi

if stage 'Vercel: 자동 점검용 우회 토큰'; then
  say 'Settings → Deployment Protection → Protection Bypass for Automation → 토큰 만들기 → 복사.'
  need VERCEL_AUTOMATION_BYPASS_SECRET token '우회 토큰 (보이지 않음):' hidden
  say '✓ 꼴이 맞다. 다음에도 쓰려면 셸이나 .env.deploy.local(커밋하지 않는다)에 둔다.'
fi

if stage '다시 배포하고 점검'; then
  say 'Deployments → 맨 위 Production → ⋯ → Redeploy. 끝나면:'
  pause
  need OBSERVER_DEPLOY_URL https_url '운영 주소 (https://….vercel.app):'
  need SUPABASE_URL supabase_url 'Project URL (https://<ref>.supabase.co):'
  need SUPABASE_PUBLISHABLE_KEY publishable 'Publishable key (sb_publishable_…):'
  need VERCEL_AUTOMATION_BYPASS_SECRET token '우회 토큰 (보이지 않음):' hidden
  # Exported to deploy:check only: this shell's children, nothing on disk.
  export OBSERVER_DEPLOY_URL SUPABASE_URL SUPABASE_PUBLISHABLE_KEY VERCEL_AUTOMATION_BYPASS_SECRET
  run npm run deploy:check
  say '통과하면 브라우저로 운영 주소를 열어 한 판을 끝까지 한다.'
fi

printf '\n\033[1m✓ 끝\033[0m\n'
