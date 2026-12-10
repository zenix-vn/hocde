-include .env
export

up:      ; docker compose up -d db redis minio
down:    ; docker compose down
migrate: ; migrate -path apps/api/db/migrations -database "$(DATABASE_URL)" up
api:     ; cd apps/api && go run ./cmd/api
web:     ; cd apps/web && pnpm dev
content-validate: ; cd apps/api && go run ./cmd/contentimport -validate $(addprefix ../../,$(dir $(wildcard content/*/*/_course.yaml)))
content-import:   ; cd apps/api && go run ./cmd/contentimport $(addprefix ../../,$(dir $(wildcard content/*/*/_course.yaml)))
test:    ; cd apps/api && go test ./... && cd ../web && pnpm lint
# Audio đọc bài bằng VieNeu-TTS (TTS_DIR = repo VieNeu-TTS đã `uv sync`). Chạy lại chỉ tạo câu mới.
TTS_DIR ?= /Volumes/DATA/TTS
TTS_VOICE ?= Đoan Trang
tts:
	mkdir -p scripts/tts/out
	uv run --no-project --with pyyaml python scripts/tts/yaml2json.py content > scripts/tts/out/lessons.json
	cd apps/web && node --experimental-strip-types --no-warnings scripts/narration-list.ts < ../../scripts/tts/out/lessons.json > ../../scripts/tts/out/texts.jsonl
	uv run --project $(TTS_DIR) python scripts/tts/generate.py scripts/tts/out/texts.jsonl scripts/tts/out --voice "$(TTS_VOICE)"
tts-upload:
	rsync -rt --delete scripts/tts/out/vi scripts/tts/out/manifest.json zenix-server:/usr/local/lsws/hocde.vn/html/audio/
	ssh zenix-server 'cd /usr/local/lsws/hocde.vn/html/audio && find . -type d -exec chmod 755 {} + && find . -type f -exec chmod 644 {} +'
