---
title: FinnGraph 인프라 구축과 운영
project: FinnGraph
summary: 금융 지식그래프 서비스의 AWS 인프라를 Terraform으로 구성하고, 서비스 5개의 CI/CD, 모니터링, 팀 계정 관리를 맡았습니다.
weight: 1
period: 2026.07 – 2026.11
team: 3인 · SW마에스트로
role: 인프라·DevOps 전담 (7~9월은 데이터 수집 개발)
stack:
  [
    AWS,
    Terraform,
    Packer,
    Docker Compose,
    GitHub Actions,
    SSM,
    Prometheus,
    Grafana,
    k6,
    Okta,
    Tailscale,
  ]
# 공개 저장소나 블로그 글이 생기면 아래처럼 추가합니다. 비어 있으면 화면에 나오지 않습니다.
# links:
#   - label: 인프라 코드
#     url: https://github.com/...
links: []
---

## 개요 {#overview}

FinnGraph는 국내 상장사의 뉴스·공시·재무 데이터를 기업·산업·제품·공급망 관계로 묶은 지식그래프 서비스입니다. 어떤 이슈가 생겼을 때 뉴스에 직접 나온 기업뿐 아니라, 공급망이나 경쟁 관계로 영향을 받을 수 있는 기업까지 관계 경로와 근거를 함께 보여 줍니다. 사용자는 이슈, 종목, 테마 화면에서 관련 기업과 이슈의 흐름을 확인하고, 그래프 화면에서 기업 간 관계를 따라가 투자에 더 넓은 시야를 제공합니다.

서비스는 웹 클라이언트, API 게이트웨이(Go), 백엔드(Spring), AI 서버(Python), 데이터 수집(Airflow)으로 구성되어 있습니다. 저는 이 서비스가 돌아가는 AWS 인프라와 배포·운영 환경을 혼자 맡아 진행했습니다.

## AWS 환경 구성 {#aws .num}

<!-- TODO: 그림의 RDS 대기 인스턴스는 2026-10-21 Single-AZ 전환 때 제거했다. 그림을 고친 뒤 공개한다. -->

![FinnGraph prod 아키텍처](architecture.png "prod 아키텍처")

#### 구성

- VPC를 public / app / data / data-egress 4계층 서브넷으로 분리 했습니다.
  - data에는 RDS를 두었고, 인터넷 경로가 없습니다.
  - data-egress에는 Neo4j를 두었고, NAT를 통해서만 외부로 나갑니다.
- 외부 진입점은 CloudFront(웹)와 ALB(API) 두 곳입니다.
  - AI 서버로 바로 가는 경로를 없애고 게이트웨이를 거쳐서만 호출되게 했습니다. 요청 한도와 경로 정책이 모든 API에 똑같이 적용됩니다.
- Airflow, Grafana, Neo4j, RDS 같은 운영 도구는 내부 ALB와 `prod.internal` 사설 도메인으로 묶고, VPN 안에서만 접근하게 했습니다.
- 서버 이미지는 Packer로 만든 공통 AMI 하나로 통일했습니다. Docker, compose, ECR credential helper가 들어 있고 버전이 고정되어 있습니다.
- Neo4j, Redis, Tailscale, node-exporter처럼 항상 떠 있어야 하는 컨테이너는 SSM State Manager로 실행 상태를 유지합니다.

#### 설계 이유 {.why}

- **data와 data-egress를 나눈 이유:** RDS는 관리형 서비스라 서버가 외부로 나갈 일이 없어서, 인터넷 경로가 없는 data 서브넷에 두었습니다. Neo4j는 관리형을 쓰지 않고 EC2에 직접 띄웠기 때문에 이미지와 패키지를 받거나 SSM·ECR에 붙으려면 외부로 나가는 경로가 필요합니다. 그래서 NAT를 거쳐 나가는 경로만 있는 data-egress 서브넷을 따로 두었습니다. 외부에서 들어오는 경로는 두 서브넷 모두 없습니다.
- **AMI를 직접 생성한 이유:** user_data로 매번 설치하면 외부 저장소 상태에 따라 결과가 달라질 수 있습니다. AMI에 미리 넣어 두면 같은 AMI로 만든 서버는 같은 상태에서 시작해 예측 가능해진다는 장점이 있어 직접 생성해 사용했습니다.
- **SSM State Manager를 쓰는 이유:** 서버를 새로 만들어도 사람이 접속해서 컨테이너를 띄울 필요가 없습니다. 서버가 늘어나도 태그만 맞으면 같은 설정이 적용됩니다.

## IaC {#iac .num}

{{< repo url="https://github.com/swmaestro-3back/finngraph-infra/tree/main/terraform" label="finngraph-infra/terraform" >}}

인프라는 Terraform, Packer로 구축했습니다.

### 디렉터리와 state 구조

```
terraform/
├── 01-bootstrap   # state 버킷, GitHub OIDC provider
├── 02-global      # Route53 존, SES, Okta SAML, ECR, CD용 IAM 역할
├── modules        # network, alb, ec2, rds (직접 구현)
└── envs
    ├── dev        # 구성 요소별 파일 + locals.tf
    ├── prod
    └── prod-db    # PostgreSQL DB·역할·권한
```

- backend(state 저장소)는 s3를 사용하였고, 루트별로 state를 분리하여 관리했습니다.
- 환경 루트 안에서는 `network.tf`, `rds.tf`, `app.tf`처럼 구성 요소별로 파일을 나누고, 구성 요소의 설정값은 `locals.tf`에 모아서 관리했습니다.

#### 설계 이유 {.why}

- **루트를 나눈 기준은 "언제, 어떤 조건에서 apply하는가"입니다.**
  - `01-bootstrap`: 다른 루트가 쓰는 state 버킷과 OIDC provider는 다른 루트보다 먼저 있어야 해서 따로 두고 한 번만 apply했습니다.
  - `02-global`: 환경과 상관없이 하나만 있으면 되는 리소스(Route53 존, SES, Okta SAML, ECR, CD 역할)는 여기서 관리했습니다.
  - `envs/dev`, `envs/prod`: state가 분리되어 있어서 dev를 apply해도 prod state는 건드리지 않습니다.
  - `envs/prod-db`: `postgresql` provider는 RDS에 직접 접속해야 해서 VPN 안에서만 실행할 수 있습니다. 실행 조건이 다른 루트와 달라서 분리했습니다.

### 이름과 태그 규칙

| 대상          | 규칙                                               | 예시                                              |
| ------------- | -------------------------------------------------- | ------------------------------------------------- |
| AWS 리소스    | `finngraph-{env}-{component}`                      | `finngraph-prod-app-a`, `finngraph-dev-db`        |
| IAM 정책 문서 | `{구성 요소}_{용도}`                               | `app_pull_image`, `etl_invoke_bedrock`            |
| ECR 저장소    | `finngraph/{service}`                              | `finngraph/api-gateway`                           |
| SSM 파라미터  | `/finngraph/{env}/app/{service}/{KEY}`             | 마지막 마디가 환경 변수 이름                      |
| 로그 그룹     | `/finngraph/{env}/{service}`                       | `/finngraph/prod/backend`                         |
| 기본 태그     | `Project`, `Environment`, `ManagedBy`, `Workspace` | provider `default_tags`로 모든 리소스에 자동 적용 |

#### 설계 이유 {.why}

- **이름과 태그로 권한을 분리:** prod CD 역할은 이름이 `finngraph-prod-app-*`이고 `Environment=prod` 태그가 붙은 인스턴스에만 SSM 명령을 보낼 수 있습니다. Prometheus도 같은 이름과 태그로 수집 대상을 찾고, SSM State Manager도 `Environment` 태그로 대상 서버를 고릅니다. 그래서 앱 서버를 한 대 더 만들어도 이름 규칙만 맞추면 IAM 정책이나 모니터링 설정을 고칠 필요가 없습니다.
- **`Workspace` 태그:** 값이 `terraform/envs/prod`처럼 루트 경로라서, 콘솔에서 리소스를 보고 어느 코드가 관리하는지 바로 찾을 수 있습니다.
- **SSM 파라미터 경로:** 경로의 마지막 마디를 환경 변수 이름으로 정해 두었기 때문에, 배포 액션은 경로 하나만 받아서 서비스의 env 파일 전체를 만들 수 있습니다.

### 모듈

| 모듈      | 만드는 것                                                       |
| --------- | --------------------------------------------------------------- |
| `network` | VPC, 4계층 서브넷, 라우트 테이블, NAT, S3 게이트웨이 엔드포인트 |
| `ec2`     | IAM 역할, 인스턴스 프로파일, 인스턴스                           |
| `alb`     | ALB, HTTPS 리스너, 대상 그룹, 호스트 규칙                       |
| `rds`     | RDS, KMS 키, 파라미터 그룹, 서브넷 그룹                         |

#### 설계 이유 {.why}

- **공개 모듈 대신 직접 만든 이유**
  - 공개 모듈은 필요한 설정이 입력 변수로 열려 있지 않은 경우가 있어서, 콘솔에서 만든 기존 리소스를 그대로 import할 수 없는 경우도 있었습니다.
  - 최근처럼 취약점 패치가 빠르게 나오는 상황에서는, 외부 모듈의 업데이트를 기다리지 않고 직접 고쳐서 바로 대응할 수 있는 구조가 낫다고 판단했습니다.

### 서버 이미지 (Packer)

모든 서버(앱, ETL, Neo4j, VPN 라우터, 모니터링)는 Packer로 만든 공통 AMI 하나에서 시작합니다.

- **빌드:** Canonical 공식 Ubuntu 26.04 arm64 최신 AMI에서 시작합니다. dev 프라이빗 서브넷에서 공인 IP 없이 빌드하고, Packer도 SSH 포트 대신 Session Manager로 접속합니다. 빌드용 임시 IAM 프로필에는 SSM 권한만 주었습니다.
- **설치 순서:** cloud-init 완료 대기 → 보안 패치 → Docker 공식 저장소에서 Docker·containerd·buildx·compose를 버전 지정 설치 후 `apt-mark hold` → ECR credential helper 설치와 `ubuntu` 사용자의 `credsStore`를 `ecr-login`으로 설정 → AWS CLI 설치 → apt 캐시와 cloud-init 기록 정리 순서로 진행합니다.
- **결과물:** 이름은 `finngraph-docker-base-{빌드 시각}`이고, `Role=docker-base` 태그가 붙습니다. 원본 AMI 이름은 `BaseAMI` 태그에 남기고, 루트 볼륨은 암호화합니다.
- **Terraform 연결:** `data "aws_ami"`가 `Role=docker-base` 태그가 붙은 최신 자체 AMI를 찾아 모든 서버에 넘깁니다.

#### 설계 이유 {.why}

- **버전 고정과 `apt-mark hold`:** 이미 운영 중이던 서버와 Docker·compose 버전을 똑같이 맞추고, 자동 업그레이드로 서버마다 버전이 달라지지 않게 했습니다.
- **ECR credential helper:** 배포 액션은 `ubuntu` 사용자로 이미지를 받습니다. credential helper가 인스턴스 역할로 ECR 인증을 처리하기 때문에, 배포 스크립트에 `docker login` 단계가 없습니다.
- **새 AMI가 기존 서버를 바꾸지 않게:** `ec2` 모듈이 `ami` 변경을 무시하므로, AMI를 다시 만들어도 운영 중인 서버는 교체되지 않습니다. 새로 만드는 서버부터 새 AMI를 씁니다.
- **cloud-init 기록 정리:** 이 AMI로 만든 서버가 처음 부팅할 때 cloud-init이 처음부터 다시 실행되게 하려고 빌드 마지막에 기록을 지웠습니다.

#### 아쉬운 점

AWS CLI를 snap으로 설치했는데, SSM으로 실행한 셸에서 snap CLI의 출력이 파일로 저장되지 않는 문제가 생겼습니다. 배포 스크립트에서 우회했고, AMI를 다시 만들 때 공식 설치본으로 바꾸기로 했습니다.

## CI/CD {#cicd .num}

{{< repo url="https://github.com/swmaestro-3back/github-actions" label="swmaestro-3back/github-actions" >}}

팀 공용 저장소에 reusable workflow와 composite action을 만들고, 서비스 레포는 인자만 넣어 호출하도록 CI/CD를 구성했습니다.

#### 구성

| 이름 | 종류 | 역할 |
| --- | --- | --- |
| `docker.delivery` | reusable workflow | 이미지를 빌드해 ECR에 올리고, 배포에 쓸 다이제스트를 출력합니다. |
| `ssm-deploy` | composite action | SSM으로 서버의 compose 서비스를 새 이미지로 바꾸고, 실패하면 이전 상태로 롤백합니다. |
| `ecr-tag` | composite action | release 때 이미지를 다시 빌드하지 않고 기존 이미지에 버전 태그만 붙입니다. |

- dev는 `develop`에 push하면, prod는 GitHub Release를 발행하면 배포됩니다.
- GitHub OIDC로 AWS 역할을 받아서 장기 액세스 키 없이 실행합니다.

서비스 레포에서는 아래처럼 인자만 넘겨서 배포합니다.

```yaml
- name: 배포
  uses: swmaestro-3back/github-actions/actions/ssm-deploy@main
  with:
    instance_id: ${{ secrets.DEPLOY_INSTANCE_ID }}
    compose_dir: /home/ubuntu/finngraph-gateway
    compose_source: deploy/dev/compose.yaml
    service: gateway
    image_env_var: GW_IMAGE
    image_name: finngraph/api-gateway
    image_digest: ${{ needs.deliver.outputs.image_digest }}
    health_url: http://127.0.0.1:8090/healthz
```

#### 설계 이유 {.why}

- **공용화한 이유:** 게이트웨이, 백엔드, AI 서버, ETL 레포에 같은 빌드·배포 job이 각각 들어가야 했습니다. 같은 코드가 레포마다 있으면 고칠 때도 레포마다 고쳐야 하고, 새 서비스를 붙일 때마다 처음부터 다시 구현해야 합니다. 그래서 중복되는 로직을 공용 저장소에 묶고, 입력 인자를 인터페이스로 제공해서 레포는 값만 넣어 쓰도록 바꿨습니다.

#### 결과

- 배포 로직(약 380줄)은 `ssm-deploy` 한 곳에만 있고, 각 레포는 10여 줄의 인자로 호출합니다. 4개 레포에 복사했다면 약 1,500줄이 됐을 코드를 한 곳에서 관리합니다.
- 공용 액션에 여러 서비스 배포와 추가 이미지 기능을 넣을 때도, 기존 입력은 그대로 두어서 게이트웨이·백엔드·AI 서버 레포의 워크플로는 고치지 않았습니다.

## 모니터링 {#monitoring .num}

#### 구성

- 모니터링 서버에 Prometheus와 Grafana를 구성했습니다.
  - EC2 태그로 수집 대상을 자동으로 찾기 때문에, 서버를 추가해도 설정을 바꿀 필요가 없습니다.
  - 모든 서버에 node-exporter를 배포하고, 백엔드는 `/actuator/prometheus`에서 수집합니다.
- Slack 알림은 수집 대상 다운, 디스크 85%, 백엔드 5xx 비율 5% 세 가지를 설정했습니다.
- dev 지표도 같은 Prometheus에서 수집하도록 VPC peering을 연결했습니다. 통신은 "prod 모니터링 → dev 수집 포트"만 허용했습니다.
- Bedrock 호출·토큰 대시보드와, k6 결과를 받는 remote write를 추가했습니다.
- Airflow 태스크 로그는 서버가 아니라 S3에 저장하고, 30일 후 삭제합니다.

#### 부하 테스트

실제 화면이 호출하는 요청 목록을 그대로 재현하는 k6 시나리오를 만들고 두 번 시험했습니다.

|        | 1차 (prod, 10/27)                      | 2차 (dev, 11/12)               |
| ------ | -------------------------------------- | ------------------------------ |
| 처리량 | 초당 7.2건에서 한계, 이후 0으로 떨어짐 | p95 1초 이내에서 초당 약 180건 |
| 병목   | DB (CPU 99%, 앱 서버 CPU 7% 이하)      | 앱 서버 CPU (DB CPU 29%)       |

![1차 부하 테스트 중 DB와 앱 서버의 CPU](loadtest-cpu.png "1차 부하 테스트 중 DB와 앱 서버의 CPU 사용률")

- 1차에서 Performance Insights로 확인해 보니 쿼리 2개가 DB 부하의 61%를 차지했습니다(최신 기준일 조회 37%, 52주 최고·최저 집계 24%).
- 이 결과를 팀에 공유했고, 쿼리와 캐시 개선은 백엔드 팀원이 진행했습니다.

## 접근 관리 {#access .num}

IdP(Okta)를 도입해 계정 하나로 여러 리소스의 접근 권한을 관리했습니다. 팀원은 Okta로 로그인해서 필요한 권한만 받고, 사람이 따로 보관하는 장기 비밀값은 없앴습니다.

#### 구성

- **AWS:** Okta SAML로 콘솔과 CLI에 로그인하고, admin / developer / readonly 역할 중 하나를 받습니다.
- **VPN:** OpenVPN을 Tailscale 서브넷 라우터로 바꾸고, tailnet 로그인을 Okta에 연결했습니다.
- **DB:** RDS IAM 인증과 역할별 DB 사용자로 바꿔서, 사람이 쓰는 DB 비밀번호를 없앴습니다.

#### 설계 이유 {.why}

- **IdP를 도입한 이유:** 팀원마다 공용 IAM 사용자의 장기 액세스 키, VPN 계정, DB 비밀번호를 따로 관리해야 해서 번거로웠습니다. 또 장기 키는 만료되지 않기 때문에, 한 번 노출되면 어디서 쓰이고 있는지 확인하기 어렵고 키를 쓰는 곳을 모두 찾아 교체해야 합니다.
- **IAM Identity Center를 쓰지 않은 이유:** 프로젝트용으로 받은 샌드박스 계정이라 SCP가 Identity Center(`sso:*`)를 막고 있었습니다. 그래서 IAM SAML provider를 직접 만들어 Okta와 연결했습니다.
- **OpenVPN에서 Tailscale로 바꾼 이유:** 처음에는 OpenVPN으로 구현했지만, WireGuard 기반인 Tailscale이 구현과 관리가 더 쉬웠습니다. 인증과 접근 정책은 tailnet이 처리하므로 AWS에는 라우터만 두면 되고, VPN 계정을 따로 관리하지 않아도 됩니다.
