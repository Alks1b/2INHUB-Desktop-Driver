# hid-virtual

Windows 命名管道虚拟 HID 台架：用真实 `HidConnection` 的 OVERLAPPED 读/写路径跑完整协议场景，不需要接实体键盘。

```bash
cd twoinhub
npm run test:hid-virtual
npm run test:hid-virtual -- s99
```

说明、结构、当前 S99 场景和扩展方式见 [docs/hid-virtual-bench.md](../../docs/hid-virtual-bench.md)。
