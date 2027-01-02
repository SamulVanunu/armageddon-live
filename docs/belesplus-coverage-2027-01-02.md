# BeleşPlus screenshot coverage — 2027-01-02

Scope: 61 distinct readable labels from nine screenshots, not the full reported 205-record catalog. The visible rows may come from the entire app; individual Plus membership is not established. Comparison: `data/direct-tr.json` and committed `data/antensiztv.m3u` only. The other runtime service snapshots were not checked. A catalog match does not establish playback.

- 24 direct matches at baseline; 4 additional Antensiz snapshot matches.
- 33 labels not found in those two snapshots at baseline.
- Göpsen TV added as a direct publisher-invited source in `c8b2ff6`; 32 labels remain unmatched in the checked snapshots. Live playback and DNS resolution from this environment remain unverified.
- Official web viewing pages are research links, not HLS endpoints. No protected media or access controls were fetched or bypassed. Production deployment is held.

| Channel | Coverage | Source evidence / next step |
|---|---|---|
| Yol TV | Direct: YOL TV; also Antensiz | Catalog match only; device playback not verified. |
| Sercem TV | Direct: Sercem TV | Catalog match only; device playback not verified. |
| Su TV | Not matched | [Publisher/platform documentation](https://sutvhaber.com/) — Official site publishes video/live content; continuous IPTV feed and app distribution not established. |
| Balkan Türk | Not matched | [Publisher/platform documentation](https://balkanturktv.com/) — Publisher site identified in launch report; current same-channel availability unconfirmed. |
| Tek Rumeli TV | Not matched | [Association viewing page](https://www.bttdd.org.tr/canli-yayin/tek-rumeli-tv.html); [RTÜK Tek Rumeli decision](https://rtuk.gov.tr/UstKurulKarar/Detay/20096) distinguishes this broadcaster from [Metropol's RumeliTV](https://rtuk.gov.tr/UstKurulKarar/Detay/19607). Do not merge; current Internet feed is unconfirmed. |
| Karadeniz TV | Not matched | [July 2026 comeback announcement](https://www.rizetakip.com/Haber/karadeniz-tv-16-yil-sonra-geri-donuyor-51471) identifies Zihni Cinan's Karadeniz TV. Exact screenshot edition and ongoing service are unconfirmed; do not substitute MaviKaradeniz or KRT. |
| Luys TV | Direct: Luys TV | Catalog match only; device playback not verified. |
| Türkmeneli TV | Not matched | [Publisher/platform documentation](https://www.turkmenelitv.com/sayfalar/canli-tv) — Official viewing page and KabloTV presence; third-party feed not documented. |
| Uygur News TV | Not matched | Exact publisher identity and independent authorized source remain unverified. |
| Anadolu Dernek TV | Not matched | [D Anadolu broadcaster](https://www.anadoludernekmedya.com.tr/) identifies its registered service as D Anadolu; [Türksat list](https://www.turksat.com.tr/en/satellite/turksat-frequency-list?page=3) corroborates that current satellite name. The screenshot's older label and exact feed still require corroboration. Satellite carriage is not an Internet feed. |
| Göpsen TV | New direct config | [Publisher/platform documentation](https://www.gopsentv.com/gopsentv-artik-iptv-lerde/1202/) — Publisher explicitly invites IPTV platforms to include its HLS URL; added to direct data; DNS/real playback not verified. |
| Sönmez TV | Not matched | [Publisher/platform documentation](https://sonmeztv.com/canli-izle) — Official viewing page; no confirmed app distribution feed. |
| Şaban TV | Not matched | Named film/series/thematic label; verify rights-holder channel identity, not an inferred 24/7 feed. |
| Cine 1 | Direct: Cine 1; also Antensiz | Catalog match only; device playback not verified. |
| Cine5 TV | Not matched | [Publisher/platform documentation](https://www.cine5.com/tr/about) — Current brand describes a membership-based future service; does not verify the pictured linear feed. |
| Mr. Bean | Not matched | [Banijay Rights](https://www.banijay.com/blog/2024/06/21/mr-bean-expands-into-fast/) launched a dedicated animated FAST channel; its [2025 announcement](https://www.banijay.com/blog/2025/08/26/banijay-rights-fast-sends-bean-to-samsung-tv-plus-in-the-us-and-canada/) also confirms separate animation and live-action FAST editions. Screenshot edition, Türkiye availability and app feed remain unconfirmed. |
| Dizi TV | Antensiz snapshot: DİZİTV | Named film/series/thematic label; verify rights-holder channel identity, not an inferred 24/7 feed. |
| SDM Sinema Keyfi | Not matched | Named film/series/thematic label; verify rights-holder channel identity, not an inferred 24/7 feed. |
| Muhteşem Yüzyıl | Not matched | Named film/series/thematic label; verify rights-holder channel identity, not an inferred 24/7 feed. |
| Ezel | Not matched | Named film/series/thematic label; verify rights-holder channel identity, not an inferred 24/7 feed. |
| Tivi6 | Direct: Tivi 6; also Antensiz | Catalog match only; device playback not verified. |
| Fashion One TV | Not matched | [Publisher/platform documentation](https://fashiononemag.com/channel) — Official channel information; local edition and technical feed not confirmed. |
| 1TVTR | Not matched | [Publisher/platform documentation](https://www.1tvtr.com/canli) — Official viewing page; programmatic feed and app rights unconfirmed. |
| Hür TV | Not matched | Exact publisher identity and independent authorized source remain unverified. |
| Kanal Ada | Not matched | [Kanal Ada TV](https://kanalada.com/hakkimizda) identifies itself as an independent web channel, separate from [KKTC's ADA TV](https://pio.mfa.gov.ct.tr/tv-kanallari/). Prioritize exact-name lead; screenshot logo and playable feed remain unverified. |
| Kanal Özgün | Not matched | [Özgün Medya's own report](https://ozgunmedyaajansi.com.tr/aydin-ozgun-medya-ve-stk-alanindaki-calismalarina-hiz-verdi/) identifies Kanal Özgün TV with Aydın Özgün. Confirm exact screenshot branding; no documented continuous IPTV feed yet. |
| Yeniçağ TV | Not matched | [Publisher/platform documentation](https://www.yenicaggazetesi.com/yenicag-tv-gunden-gune-buyuyor-865655h.htm) — Official source describes YouTube programming; continuous linear feed unverified. |
| Cem TV | Not matched | [October 5, 2026 management announcement reported by Oksijen](https://gazeteoksijen.com/turkiye/cem-tv-yayin-hayatini-sonlandirma-karari-aldi-291701) announced a decision to cease broadcasts. Actual last broadcast and any subsequent resumption are unverified; do not treat the existing site as proof of current availability. |
| Yaban TV | Not matched | [Publisher/platform documentation](https://www.yabantv.com/broadcast) — Official viewing page; separate distribution arrangements described in publisher FAQ. |
| TRT Belgesel | Direct: TRT Belgesel; also Antensiz | Catalog match only; device playback not verified. |
| TGRT Belgesel | Antensiz snapshot: TGRTBELGESEL | Catalog match only; device playback not verified. |
| Hayvanlar Alemi | Not matched | Exact publisher identity and independent authorized source remain unverified. |
| Yaban Hayatı | Not matched | Exact publisher identity and independent authorized source remain unverified. |
| Tarım TV | Not matched | [Publisher/platform documentation](https://www.turktarim.gov.tr/Haber/1322/tarim-orman-ekrani-yepyeni-yuzuyle-yayinda) — Ministry's Tarım Orman Ekranı and similarly named commercial channel must be distinguished. Program sharing protocol is not blanket feed authorization. |
| AgroTV | Not matched | [Publisher masthead](https://www.agrotv.com.tr/kunye/) identifies Agro Televizyon ve Radyo Yayıncılık A.Ş.; [live viewing](https://www.agrotv.com.tr/canli-yayin) and [platform information](https://www.agrotv.com.tr/agro-tv-frekans-ve-platform-bilgileri) are available. Distinct from Tarım TV and Çiftçi TV; third-party feed unverified. |
| Çiftçi TV | Direct: Ciftci TV; also Antensiz | Catalog match only; device playback not verified. |
| TRT 2 | Direct: TRT 2; also Antensiz | Catalog match only; device playback not verified. |
| GZT | Direct: GZT TV | Catalog match only; device playback not verified. |
| Bi Kanal | Direct: Bi Kanal | Catalog match only; device playback not verified. |
| TRT EBA | Direct: TRT EBA | Catalog match only; device playback not verified. |
| ATV Avrupa | Not matched | [Publisher/platform documentation](https://www.atvavrupa.tv/canli-yayin) — Official viewing page; distinct international feed, not ATV domestic. |
| Euro Star | Not matched | [Publisher/platform documentation](https://www.dogusyayingrubu.com.tr/hakkimizda/markalarimiz/televizyon/eurostar) — Official channel info and viewing link; international edition distinct from Star TV. |
| TV8 int | Not matched | [Publisher/platform documentation](https://www.tv8.com.tr/sayfa-tv8-int) — Publisher channel/license identity; distinct international edition, no direct feed documentation. |
| Show Türk | Direct: Show Turk | Catalog match only; device playback not verified. |
| Kanal 7 Avrupa | Direct: Kanal 7 Avrupa | Catalog match only; device playback not verified. |
| TRT 1 | Direct: TRT 1; also Antensiz | Catalog match only; device playback not verified. |
| Show TV | Direct: Show TV; also Antensiz | Catalog match only; device playback not verified. |
| ATV | Antensiz snapshot: ATV | Catalog match only; device playback not verified. |
| NOW | Not matched | [Publisher/platform documentation](https://www.nowtv.com.tr/canli-yayin) — Official viewing/EPG page; no direct third-party feed confirmed. |
| Star TV | Antensiz snapshot: Star Tv | Catalog match only; device playback not verified. |
| TV8 | Direct: TV8; also Antensiz | Catalog match only; device playback not verified. |
| 360 | Direct: 360 | Catalog match only; device playback not verified. |
| Kanal 7 | Direct: Kanal 7; also Antensiz | Catalog match only; device playback not verified. |
| TRT Genç | Direct: TRT Genç | Catalog match only; device playback not verified. |
| Beyaz TV | Direct: Beyaz TV; also Antensiz | Catalog match only; device playback not verified. |
| TV8.5 | Not matched | [Broadcaster platform list](https://img.tv8bucuk.com/frekans-bilgileri) and [TV+ listing](https://tvplus.com.tr/canli-tv/tv85-hd--188) corroborate a distinct TV8.5 service. Neither establishes a third-party Internet feed. |
| Teleon | Not matched | Exact publisher identity and independent authorized source remain unverified. |
| TRT Avaz | Direct: TRT Avaz | Catalog match only; device playback not verified. |
| TRT Kürdi | Direct: TRT Kurdî | Catalog match only; device playback not verified. |
| TRT Türk | Direct: TRT Türk | Catalog match only; device playback not verified. |
| TV4 | Direct: TV 4; also Antensiz | Catalog match only; device playback not verified. |
