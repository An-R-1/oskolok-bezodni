# 3D-ігри в браузері

## ▶ Грати

- **[Головна сторінка з усіма іграми](https://an-r-1.github.io/oskolok-bezodni/)**
- [Острів: королівський бій](https://an-r-1.github.io/oskolok-bezodni/island/)
- [Неоновий прибій ’86](https://an-r-1.github.io/oskolok-bezodni/neon/)
- [ZombieSurvivalFPS, прототип](https://an-r-1.github.io/oskolok-bezodni/zombie/)
- [ЗОНА ВОГНЮ — командний 3D-шутер](https://an-r-1.github.io/oskolok-bezodni/shooter/)
- [ОСКОЛОК БЕЗОДНІ — 3D survival action-RPG](https://an-r-1.github.io/oskolok-bezodni/abyss/)

П’ять 3D-ігор на Three.js. У «Зоні вогню» та «Осколку Безодні» усе створено процедурно (моделі, текстури, звук), без зовнішніх файлів.

| Гра | Жанр | Папка |
|---|---|---|
| **ЗОНА ВОГНЮ** | командний 3D-шутер 6 на 6 (БАГРЯНІ проти СИНІХ), боти з ШІ | [`shooter/`](shooter/) |
| **Осколок Безодні** | 3D survival action-RPG, темне фентезі, база + підземелля + боси | [`abyss/`](abyss/) |
| **Острів: королівський бій** | 32 бійці, боти, парашут, машини; другий режим «FPV-фронт» | [`island/`](island/) |
| **Неоновий прибій ’86** | відкрите приморське місто, водіння, місії | [`neon/`](neon/) |
| **ZombieSurvivalFPS** | прототип шутера від першої особи, етап 04: перша карта | [`zombie/`](zombie/) |

`island/`, `neon/` і `zombie/` містять готові збірки. Моделі в `zombie/models/` є частиною гри й не призначені для окремого використання.

## Грати
Головна сторінка з усіма іграми: `index.html` у корені (GitHub Pages).
Усі ігри, крім ZombieSurvivalFPS, це один `index.html` у своїй папці, його можна відкрити й локально. ZombieSurvivalFPS потребує локального сервера.

## Збірка з вихідників
```
cd shooter   # або abyss; інші ігри вже зібрані
npm i
npm run build
```
