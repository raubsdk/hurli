# Linux build image for `task build:linux`. Ubuntu 22.04 keeps the glibc floor the old CI used.
FROM ubuntu:22.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential ca-certificates curl file unzip xdg-utils patchelf \
      libssl-dev libxdo-dev libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal \
    && curl -fsSL https://bun.sh/install | bash
# linuxdeploy (AppImage) is itself an AppImage; containers have no FUSE.
ENV PATH=/root/.cargo/bin:/root/.bun/bin:$PATH APPIMAGE_EXTRACT_AND_RUN=1
# Docker's x86 emulation on Apple Silicon rejects the AppImage magic in ELF bytes 8-10 ("Exec format error").
# Pre-seed Tauri's cache with a copy that has them zeroed; Tauri skips the download when the file exists.
RUN p=/root/.cache/tauri/linuxdeploy-plugin-appimage.AppImage && mkdir -p "${p%/*}" \
    && curl -fsSL -o "$p" "https://github.com/linuxdeploy/linuxdeploy-plugin-appimage/releases/download/continuous/linuxdeploy-plugin-appimage-$(uname -m).AppImage" \
    && printf '\0\0\0' | dd of="$p" bs=1 seek=8 conv=notrunc && chmod +x "$p"
WORKDIR /src
