const zoomLevels = [1, 1.5, 2, 3, 4];
const imageKinds = new Set(['image', 'diagram']);
const kindLabels = {image: 'Screenshot', diagram: 'Diagram', video: 'Video', attachment: 'Attachment'};

export function proofLabel(block) {
  return block.caption || block.label || kindLabels[block.kind];
}

export function createProofViewer(dialog) {
  const get = name => dialog.querySelector('#proof-' + name);
  const stage = get('stage');
  const previous = get('prev'), next = get('next');
  const zoomOut = get('zoom-out'), zoomIn = get('zoom-in'), fit = get('fit');
  let items = [], index = 0, level = 0, image;

  function replacePreview(preview) {
    stage.querySelector('video,audio')?.pause();
    stage.replaceChildren(...(preview ? [preview] : []));
  }

  function sizeImage() {
    if (!image?.naturalWidth || !stage.clientWidth || !stage.clientHeight) return;
    const scale = Math.min(stage.clientWidth / image.naturalWidth, stage.clientHeight / image.naturalHeight, 1);
    image.width = Math.floor(image.naturalWidth * scale * zoomLevels[level]);
  }

  function setZoom(target) {
    const focused = document.activeElement;
    const x = (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth;
    const y = (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight;
    level = Math.max(0, Math.min(target, zoomLevels.length - 1));
    sizeImage();
    stage.scrollLeft = stage.scrollWidth * x - stage.clientWidth / 2;
    stage.scrollTop = stage.scrollHeight * y - stage.clientHeight / 2;
    fit.textContent = level ? zoomLevels[level] * 100 + '%' : 'Fit';
    fit.setAttribute('aria-label', level ? fit.textContent + ' of fit. Reset zoom' : 'Fit image to view');
    zoomOut.disabled = level === 0;
    zoomIn.disabled = !image?.naturalWidth || level === zoomLevels.length - 1;
    if ((focused === zoomOut || focused === zoomIn) && focused.disabled && !get('zoom').hidden) fit.focus();
  }

  function draw() {
    const {block, side} = items[index];
    const {kind, src} = block;
    const caption = proofLabel(block);
    const isImage = imageKinds.has(kind);
    const url = new URL(src, location.origin);
    const isAudio = kind === 'attachment' && /\.(aac|m4a|mp3|ogg|opus|wav|weba)$/i.test(url.searchParams.get('path') || url.pathname);
    get('title').textContent = caption;
    const position = items.length > 1 ? (index + 1) + ' of ' + items.length : '';
    get('position').textContent = [side, position].filter(Boolean).join(' · ');
    get('original').href = src;
    get('browse').hidden = items.length === 1;
    get('zoom').hidden = !isImage;
    previous.disabled = index === 0;
    next.disabled = index === items.length - 1;

    const preview = document.createElement(isImage ? 'img' : kind === 'video' ? 'video' : isAudio ? 'audio' : 'p');
    image = isImage ? preview : undefined;
    if (preview.tagName === 'P') {
      preview.textContent = 'Use Open original to view this attachment.';
    } else {
      preview.referrerPolicy = 'no-referrer';
      preview.addEventListener('error', () => {
        if (!preview.isConnected) return;
        const error = document.createElement('p');
        error.textContent = 'Preview unavailable. Try opening the original.';
        get('zoom').hidden = true;
        replacePreview(error);
      });
      if (isImage) {
        preview.alt = caption;
        preview.addEventListener('load', () => setZoom(0), {once: true});
      } else {
        preview.controls = true;
        preview.preload = 'metadata';
        preview.playsInline = true;
      }
      preview.src = src;
    }
    replacePreview(preview);
    stage.scrollTo(0, 0);
    setZoom(0);
  }

  function navigate(direction) {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const focused = document.activeElement;
    index = target;
    draw();
    if (focused.disabled || get('zoom').contains(focused)) stage.focus({preventScroll: true});
  }

  const observer = new ResizeObserver(sizeImage);
  observer.observe(stage);
  previous.onclick = () => navigate(-1);
  next.onclick = () => navigate(1);
  zoomOut.onclick = () => setZoom(level - 1);
  zoomIn.onclick = () => setZoom(level + 1);
  fit.onclick = () => setZoom(0);
  get('close').onclick = () => dialog.close();
  dialog.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        event.target.matches('video,audio')) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (event.target === stage && stage.scrollWidth > stage.clientWidth) return;
      event.preventDefault();
      navigate(event.key === 'ArrowLeft' ? -1 : 1);
    } else if (image?.naturalWidth && ['+', '=', '-', '0'].includes(event.key)) {
      event.preventDefault();
      setZoom(event.key === '0' ? 0 : level + (event.key === '-' ? -1 : 1));
    }
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    replacePreview();
    items = [];
    image = undefined;
    get('original').removeAttribute('href');
  });

  return (collection, current) => {
    items = collection;
    index = items.indexOf(current);
    dialog.showModal();
    draw();
  };
}
