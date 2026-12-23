<div align="center">

[English](README.md) · **Türkçe**

<img src="assets/readme/logo.gif" alt="Fynext terminalde açılıyor: harfler ve sayılar uçarak logoyu oluşturuyor" width="860" />

### Terminalinde yaşayan kodlama ajanı

Projeni okur, kodu yazar, testleri çalıştırır ve riskli her şeyden önce sana sorar.<br/>
Yerel bir modelle, kendi API anahtarınla ya da Claude planınla kullan.

![Version](https://img.shields.io/badge/version-1.1.0-ff9d2e?style=for-the-badge&labelColor=1c1c1c)
![Node.js](https://img.shields.io/badge/node-%E2%89%A5%2020-72cd9a?style=for-the-badge&labelColor=1c1c1c)
![Platform](https://img.shields.io/badge/Windows%20%C2%B7%20Linux%20%C2%B7%20macOS-6faee1?style=for-the-badge&labelColor=1c1c1c)
![License](https://img.shields.io/badge/license-MIT-f07878?style=for-the-badge&labelColor=1c1c1c)

[**Kurulum**](#kurulum) · [**Neler yapar**](#neler-yapar) · [**Motorlar**](#motorunu-seç) · [**Kılavuz**](docs/guide.md) · [**Yenilikler**](CHANGELOG.md)

</div>

## Kurulum

[Node.js](https://nodejs.org) 20 veya daha yenisi gerekli.

```bash
npm install -g github:firexystudio-lang/Fynext
```

Bir proje klasörü aç ve başlat:

```bash
fynext
```

Sonra `/engine` yazıp modelini seç ve ne istediğini söyle.

## Çalışırken gör

<p align="center">
<img src="assets/readme/demo.gif" alt="Fynext dosyayı okuyor, değişikliği gösteriyor, onay bekliyor ve testleri çalıştırıyor" width="860" />
</p>

## Neler yapar

<table>
<tr>
<td width="50%" valign="top">
<img src="assets/readme/safety.png" alt="Fynext dosya silen bir komuttan önce soruyor" />
<h3>🛡️ Sana sormadan risk almaz</h3>
Komutları ve değişiklikleri önce tam olarak gösterir. Riskli olanları her modda sorar ve <b>Hayır</b> seçili gelir. <code>/undo</code> ve <code>/rewind</code> dosyalarını geri getirir.
</td>
<td width="50%" valign="top">
<img src="assets/readme/plan.png" alt="Plan modunda sorunlar ve çözümler tablosu" />
<h3>🧭 Önce planla, sonra yap</h3>
<kbd>Tab</kbd> ile PLAN moduna geç: Fynext okur ve düşünür ama hiçbir şeyi değiştirmez. Bir daha basınca işe koyulur.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="assets/readme/computer.png" alt="Bilgisayar modu Not Defteri'ne alışveriş listesi yazıyor" />
<h3>🖥️ Bilgisayar modu <sup>yeni</sup></h3>
Windows'ta <code>/computer</code> yaz, “Firefox'u aç” de, sadece onu yapar. Her program için bir kez sorar, terminallere ve şifre yöneticilerine girmez.
</td>
<td width="50%" valign="top">
<img src="assets/readme/voice.png" alt="Fynext dinlerken söylenenler mesaj kutusuna yazılıyor" />
<h3>🎙️ Sesle konuş <sup>yeni</sup></h3>
<code>/voice</code> ya da <kbd>F2</kbd>: Türkçe, İngilizce ve daha birçok dilde. Gemini, OpenAI veya Groq'u kullan ya da sesin kendi bilgisayarında kalsın.
</td>
</tr>
</table>

**Dahası**

| | |
| :-- | :-- |
| 👀 **Yaptığını görür** | Sayfanı masaüstü ve mobil boyutta açar, bozuk duranı düzeltir. |
| 🔌 **MCP sunucuları** | GitHub, veritabanları ve fazlası; yerel ya da girişli uzak sunucular. |
| 🧠 **Skill'ler** | `SKILL.md` içeren klasörler. Claude Code için yazılanlar olduğu gibi çalışır. |
| 🤝 **Alt ajanlar** | Büyük işler bölünür, okuyan ajanlar aynı anda çalışır. |
| ✅ **Otomatik kontrol** | Her değişiklikten sonra `tsc`, `eslint`, `ruff`, `go vet` ve `cargo check`. |
| 💸 **Harcama sınırı** | `/budget 5` ile API motoru günde beş doları aşmadan önce sorar. |
| 🖼️ **Görseller** | Ekran görüntüsünü yapıştır: <kbd>Alt</kbd>+<kbd>V</kbd>. |
| ⚙️ **Arka plan komutları** | Geliştirme sunucuları çalışırken Fynext çıktılarını okur. |
| 🤖 **Robot yüz** | Fynext'in ne yaptığını gösteren bir ESP32 ekranı ([kılavuzu](docs/robot-face.md)). |

## Motorunu seç

<p align="center">
<img src="assets/readme/engines.png" alt="On bir model motorunun menüsü" width="760" />
</p>

| | Motor | Gereken |
| :-- | :-- | :-- |
| 🏠 **Yerel** | `ollama`, `lumen` | [Ollama](https://ollama.com/download); Lumen için ek program gerekmez. Kodun bilgisayarında kalır. |
| ⭐ **Claude planı** | `claude-code` | [Claude Code](https://code.claude.com/docs/en/setup), sonra `/login` |
| ☁️ **API anahtarı** | `openai` `anthropic` `gemini` `groq` `deepseek` `mistral` `xai` `openrouter` | `/apikey` ile sisteminin güvenli deposuna kaydedilen bir anahtar |

Bulut motorları, görevindeki mesajları ve dosyaları kendi şartlarına göre alır.

## Dokuz tema

<p align="center">
<img src="assets/readme/themes.png" alt="tokyonight, catppuccin, gruvbox ve nord temaları" width="860" />
<br/><sub>tokyonight · catppuccin · gruvbox · nord. <code>/theme</code> ile değiştir.</sub>
</p>

## Bilmen iyi olur

| Tuş | |
| :-- | :-- |
| <kbd>Tab</kbd> | BUILD ve PLAN arasında geç |
| <kbd>Shift</kbd>+<kbd>Tab</kbd> | Sormadan neyin çalışabileceğini seç |
| <kbd>Esc</kbd> | Durdur · iki kez basınca geri dön |
| <kbd>/</kbd> <kbd>@</kbd> <kbd>!</kbd> | Komutlar · dosya ekle · terminal komutu çalıştır |
| <kbd>?</kbd> | Bütün kısayollar |

```bash
fynext "bu projeyi anlat"            # ilk mesajla aç
fynext -p "src/ özetle" --plan       # cevabı yaz ve çık
fynext --continue                    # kaldığın yerden devam et
fynext doctor                        # kurulumu kontrol et
```

📖 Geri kalan her şey **[kılavuzda](docs/guide.md)** (İngilizce).

## Katkı

Hataları ve fikirleri [Issues](https://github.com/firexystudio-lang/Fynext/issues) bölümüne yazabilirsin. Bilgisayar modu ve ses çok yeni, en çok onlarla ilgili bildirimler işe yarar. Kodu değiştirmek için fork'la, `npm test` çalıştır ve pull request aç.

<div align="center">
<br/>

**Fynext'i sevdiysen bir ⭐ bırak**

[Web sitesi](https://firexy.ct.ws) · [E-posta](mailto:mfiretechh@gmail.com) · [GitHub](https://github.com/firexystudio) · [MIT Lisansı](LICENSE)

<sub>FirexyTeam tarafından ❤️ ile yapıldı</sub>

</div>
