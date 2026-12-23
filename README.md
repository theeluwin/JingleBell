# 징글벨 · 종은 두 번 울린다

크리스마스 트리에 장식할 종들을 조율하는 아기자기한 캐주얼 게임입니다. 사실 소울라이크입니다.

세키로와 컵헤드를 다 깼다면, 클리어 타임 합계 8분 언더를 목표로 해보세요.

## 로컬 실행

```sh
npm run dev
```

* [메인 게임](http://127.0.0.1:4173/)
* [패턴 연습실](http://127.0.0.1:4173/lab/)

## 테스트

```sh
npm test
```

## 설계 수정

`.yml` 파일을 저장한 뒤, 개발 서버에 `Ready`가 뜨면 새로고침하세요. `game/generated/`는 자동 생성됩니다.

| 항목 | 위치 |
| --- | --- |
| 패링·조율·이동 | [combat.yml](design/combat.yml) |
| 해금 순서·보스·패턴 | [campaign.yml](design/campaign.yml) · [bosses](design/bosses) · [patterns](design/patterns) |
| 공격·아이템 | [attacks.yml](design/attacks.yml) · [items.yml](design/items.yml) |
| 모델·무대·효과음 | [models](design/models) · [scene.yml](design/scene.yml) · [sound.yml](design/sound.yml) |

전투 시간은 ms 또는 60 Hz 프레임입니다. 예를 들어 `parryWindow: 10f`는 약 166.7ms입니다. 음표의 `at`은 접촉 시각이며 발사 시각은 `at - travel`입니다.

보스를 추가하려면 [예제](examples)의 두 파일을 첫 줄에 적힌 위치로 복사하고 `campaign.yml`의 `stages`에 `aurora`를 넣으세요.
