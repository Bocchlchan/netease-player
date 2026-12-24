use super::HifiOutputDevice;
use std::ffi::{c_char, c_void, CStr, CString};
use std::ptr::{null, null_mut};
use std::sync::mpsc::{self, Receiver, Sender};
use std::time::Duration;

const BUFFER_COUNT: usize = 3;
const BUFFER_TIMEOUT: Duration = Duration::from_millis(500);
const UTF8: u32 = 0x08000100;
type Queue = *mut c_void;
type CfString = *const c_void;

#[repr(C)]
struct AudioFormat {
    rate: f64,
    id: u32,
    flags: u32,
    bytes_per_packet: u32,
    frames_per_packet: u32,
    bytes_per_frame: u32,
    channels: u32,
    bits: u32,
    reserved: u32,
}

#[repr(C)]
struct Buffer {
    capacity: u32,
    data: *mut u8,
    size: u32,
    user_data: *mut c_void,
    descriptions_capacity: u32,
    descriptions: *mut c_void,
    description_count: u32,
}

#[repr(C)]
struct Property {
    selector: u32,
    scope: u32,
    element: u32,
}

#[link(name = "CoreAudio", kind = "framework")]
extern "C" {
    fn AudioObjectGetPropertyDataSize(
        object: u32,
        property: *const Property,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
    ) -> i32;
    fn AudioObjectGetPropertyData(
        object: u32,
        property: *const Property,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: *mut u32,
        data: *mut c_void,
    ) -> i32;
    fn AudioObjectSetPropertyData(
        object: u32,
        property: *const Property,
        qualifier_size: u32,
        qualifier: *const c_void,
        size: u32,
        data: *const c_void,
    ) -> i32;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFStringCreateWithCString(
        allocator: *const c_void,
        text: *const c_char,
        encoding: u32,
    ) -> CfString;
    fn CFStringGetLength(value: CfString) -> isize;
    fn CFStringGetMaximumSizeForEncoding(length: isize, encoding: u32) -> isize;
    fn CFStringGetCString(value: CfString, buffer: *mut c_char, size: isize, encoding: u32) -> u8;
    fn CFRelease(value: *const c_void);
}

#[link(name = "AudioToolbox", kind = "framework")]
extern "C" {
    fn AudioQueueNewOutput(
        format: *const AudioFormat,
        callback: extern "C" fn(*mut c_void, Queue, *mut Buffer),
        data: *mut c_void,
        run_loop: *const c_void,
        mode: *const c_void,
        flags: u32,
        queue: *mut Queue,
    ) -> i32;
    fn AudioQueueGetProperty(queue: Queue, property: u32, data: *mut c_void, size: *mut u32)
        -> i32;
    fn AudioQueueSetProperty(queue: Queue, property: u32, data: *const c_void, size: u32) -> i32;
    fn AudioQueueAllocateBuffer(queue: Queue, capacity: u32, buffer: *mut *mut Buffer) -> i32;
    fn AudioQueueEnqueueBuffer(
        queue: Queue,
        buffer: *mut Buffer,
        count: u32,
        descriptions: *const c_void,
    ) -> i32;
    fn AudioQueueStart(queue: Queue, time: *const c_void) -> i32;
    fn AudioQueuePrime(queue: Queue, frames: u32, prepared: *mut u32) -> i32;
    fn AudioQueuePause(queue: Queue) -> i32;
    fn AudioQueueStop(queue: Queue, immediate: u8) -> i32;
    fn AudioQueueReset(queue: Queue) -> i32;
    fn AudioQueueDispose(queue: Queue, immediate: u8) -> i32;
}

fn check(status: i32) -> Result<(), String> {
    if status == 0 {
        Ok(())
    } else {
        Err(format!("CoreAudio 错误 {status}"))
    }
}

fn property(selector: &[u8; 4], scope: &[u8; 4]) -> Property {
    Property {
        selector: u32::from_be_bytes(*selector),
        scope: u32::from_be_bytes(*scope),
        element: 0,
    }
}

fn read_property<T: Copy>(object: u32, selector: &[u8; 4], mut value: T) -> Result<T, String> {
    let mut size = std::mem::size_of::<T>() as u32;
    unsafe {
        check(AudioObjectGetPropertyData(
            object,
            &property(selector, b"glob"),
            0,
            null(),
            &mut size,
            (&mut value as *mut T).cast(),
        ))?;
    }
    Ok(value)
}

fn property_size(object: u32, selector: &[u8; 4], scope: &[u8; 4]) -> Result<u32, String> {
    let mut size = 0;
    unsafe {
        check(AudioObjectGetPropertyDataSize(
            object,
            &property(selector, scope),
            0,
            null(),
            &mut size,
        ))?;
    }
    Ok(size)
}

fn read_name(object: u32, selector: &[u8; 4]) -> Result<String, String> {
    let value: CfString = read_property(object, selector, null::<c_void>())?;
    if value.is_null() {
        return Err("无法读取 CoreAudio 设备信息".into());
    }
    unsafe {
        let size = CFStringGetMaximumSizeForEncoding(CFStringGetLength(value), UTF8) + 1;
        let mut buf = vec![0u8; size as usize];
        let ok = CFStringGetCString(value, buf.as_mut_ptr().cast(), size, UTF8);
        CFRelease(value);
        if ok == 0 {
            return Err("无法读取 CoreAudio 设备名称".into());
        }
        Ok(CStr::from_ptr(buf.as_ptr().cast())
            .to_string_lossy()
            .into_owned())
    }
}

fn output_devices() -> Result<Vec<(u32, HifiOutputDevice)>, String> {
    let default = read_property(1, b"dOut", 0u32)?;
    let mut size = property_size(1, b"dev#", b"glob")?;
    let mut ids = vec![0u32; size as usize / 4];
    unsafe {
        check(AudioObjectGetPropertyData(
            1,
            &property(b"dev#", b"glob"),
            0,
            null(),
            &mut size,
            ids.as_mut_ptr().cast(),
        ))?;
    }
    let mut devices = Vec::new();
    for object in ids {
        if property_size(object, b"stm#", b"outp").unwrap_or(0) == 0 {
            continue;
        }
        if let (Ok(id), Ok(name)) = (read_name(object, b"uid "), read_name(object, b"lnam")) {
            devices.push((
                object,
                HifiOutputDevice {
                    id,
                    name,
                    is_default: object == default,
                },
            ));
        }
    }
    Ok(devices)
}

pub(super) fn list_devices() -> Result<Vec<HifiOutputDevice>, String> {
    let mut devices: Vec<_> = output_devices()?
        .into_iter()
        .map(|(_, device)| device)
        .collect();
    devices.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
    Ok(devices)
}

fn device_is_running_somewhere(object: u32) -> Result<bool, String> {
    Ok(read_property(object, b"gone", 0u32)? != 0)
}

fn match_device_sample_rate(object: u32, rate: f64) -> Result<(), String> {
    let current_rate = || read_property(object, b"nsrt", 0.0f64);
    if current_rate()? == rate {
        return Ok(());
    }
    if device_is_running_somewhere(object)? {
        return Err("输出设备正被其他应用使用".into());
    }

    let mut size = property_size(object, b"nsr#", b"glob")?;
    let mut ranges = vec![[0.0f64; 2]; size as usize / std::mem::size_of::<[f64; 2]>()];
    unsafe {
        check(AudioObjectGetPropertyData(
            object,
            &property(b"nsr#", b"glob"),
            0,
            null(),
            &mut size,
            ranges.as_mut_ptr().cast(),
        ))?;
    }
    if !ranges
        .iter()
        .any(|[min, max]| (*min..=*max).contains(&rate))
    {
        return Err("设备不支持音源采样率".into());
    }
    if device_is_running_somewhere(object)? {
        return Err("输出设备正被其他应用使用".into());
    }
    unsafe {
        check(AudioObjectSetPropertyData(
            object,
            &property(b"nsrt", b"glob"),
            0,
            null(),
            std::mem::size_of_val(&rate) as u32,
            (&rate as *const f64).cast(),
        ))?;
    }
    let deadline = std::time::Instant::now() + Duration::from_millis(750);
    while current_rate()? != rate {
        if std::time::Instant::now() >= deadline {
            return Err("设备未确认采样率切换".into());
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    Ok(())
}

pub(super) struct DeviceRate {
    object: u32,
    uid: String,
    original: f64,
    applied: f64,
}

impl DeviceRate {
    pub(super) fn restore_if_idle(&self) -> bool {
        if read_name(self.object, b"uid ").as_deref() != Ok(self.uid.as_str()) {
            return true;
        }
        if read_property(self.object, b"nsrt", 0.0f64) != Ok(self.applied) {
            return true;
        }
        if device_is_running_somewhere(self.object).unwrap_or(true) {
            return false;
        }
        match_device_sample_rate(self.object, self.original).is_ok()
    }
}

impl Drop for DeviceRate {
    fn drop(&mut self) {
        let _ = self.restore_if_idle();
    }
}

pub(super) struct StreamFormat {
    pub sample_rate: u32,
    pub channels: usize,
    pub block_align: usize,
}

pub(super) struct Output {
    queue: Queue,
    sender: Box<Sender<usize>>,
    returned: Receiver<usize>,
    free: Vec<*mut Buffer>,
    frames: usize,
    pub device_name: String,
    pub format: StreamFormat,
    pub rate_match_deferred: bool,
}

extern "C" fn buffer_done(data: *mut c_void, _queue: Queue, buffer: *mut Buffer) {
    let sender = unsafe { &*data.cast::<Sender<usize>>() };
    let _ = sender.send(buffer as usize);
}

impl Output {
    pub fn device_sample_rate(&self) -> Option<u32> {
        let mut rate = 0.0f64;
        let mut size = std::mem::size_of_val(&rate) as u32;
        let status = unsafe {
            AudioQueueGetProperty(
                self.queue,
                u32::from_be_bytes(*b"aqsr"),
                (&mut rate as *mut f64).cast(),
                &mut size,
            )
        };
        (status == 0 && rate.is_finite() && rate > 0.0).then(|| rate.round() as u32)
    }

    fn collect(&mut self) {
        self.free
            .extend(self.returned.try_iter().map(|p| p as *mut Buffer));
    }

    pub fn wait_available(&mut self, initial: bool) -> Result<usize, String> {
        self.collect();
        if self.free.is_empty() && !initial {
            let buffer = self
                .returned
                .recv_timeout(BUFFER_TIMEOUT)
                .map_err(|_| "CoreAudio 设备未响应")?;
            self.free.push(buffer as *mut Buffer);
        }
        Ok(self.frames * if initial { self.free.len() } else { 1 })
    }

    pub fn write(&mut self, bytes: &[u8]) -> Result<(), String> {
        let buffer = self.free.pop().ok_or("CoreAudio 缓冲区不可用")?;
        unsafe {
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), (*buffer).data, bytes.len());
            (*buffer).size = bytes.len() as u32;
            check(AudioQueueEnqueueBuffer(self.queue, buffer, 0, null()))?;
        }
        Ok(())
    }

    pub fn start(&self) -> Result<(), String> {
        unsafe { check(AudioQueueStart(self.queue, null())) }
    }

    pub fn start_primed(&mut self, bytes: &[u8], playing: bool) -> Result<(), String> {
        for chunk in bytes.chunks(self.frames * self.format.block_align) {
            self.write(chunk)?;
        }
        if playing && !bytes.is_empty() {
            unsafe { check(AudioQueuePrime(self.queue, 0, null_mut()))? };
            self.start()?;
            let buffer = self
                .returned
                .recv_timeout(BUFFER_TIMEOUT)
                .map_err(|_| "CoreAudio 启动后设备未响应")?;
            self.free.push(buffer as *mut Buffer);
        }
        Ok(())
    }
    pub fn pause(&self) -> Result<(), String> {
        unsafe { check(AudioQueuePause(self.queue)) }
    }
    pub fn stop(&self) -> Result<(), String> {
        unsafe { check(AudioQueueStop(self.queue, 1)) }
    }
    pub fn reset(&self) -> Result<(), String> {
        unsafe { check(AudioQueueReset(self.queue)) }
    }
    pub fn drain(&mut self) {
        self.collect();
        while self.free.len() < BUFFER_COUNT {
            match self.returned.recv_timeout(BUFFER_TIMEOUT) {
                Ok(buffer) => self.free.push(buffer as *mut Buffer),
                Err(_) => break,
            }
        }
    }
}

impl Drop for Output {
    fn drop(&mut self) {
        if !self.queue.is_null() {
            unsafe {
                AudioQueueDispose(self.queue, 1);
            }
        }
    }
}

pub(super) fn open_output(
    device_rate: &mut Option<DeviceRate>,
    device_id: &str,
    sample_rate: u32,
    channels: usize,
) -> Result<Output, String> {
    let (object, device) = output_devices()?
        .into_iter()
        .find(|(_, d)| {
            if device_id.is_empty() {
                d.is_default
            } else {
                d.id == device_id
            }
        })
        .ok_or("所选 CoreAudio 输出设备不可用")?;
    let mut rate_match_deferred = false;
    if device_rate
        .as_ref()
        .is_some_and(|rate| rate.object != object || rate.uid != device.id)
    {
        *device_rate = None;
    }
    if let Ok(current) = read_property(object, b"nsrt", 0.0f64) {
        if device_rate
            .as_ref()
            .is_some_and(|rate| rate.applied != current)
        {
            *device_rate = None;
        }
        let target = f64::from(sample_rate);
        if current != target {
            if match_device_sample_rate(object, target).is_ok() {
                if let Some(rate) = device_rate {
                    rate.applied = target;
                } else {
                    *device_rate = Some(DeviceRate {
                        object,
                        uid: device.id.clone(),
                        original: current,
                        applied: target,
                    });
                }
            } else {
                rate_match_deferred = device_is_running_somewhere(object).unwrap_or(false);
            }
        }
    }
    let align = channels * 4;
    let frames = (sample_rate as usize / 50).max(256);
    let format = AudioFormat {
        rate: sample_rate as f64,
        id: u32::from_be_bytes(*b"lpcm"),
        flags: 1 | 8,
        bytes_per_packet: align as u32,
        frames_per_packet: 1,
        bytes_per_frame: align as u32,
        channels: channels as u32,
        bits: 32,
        reserved: 0,
    };
    let (tx, rx) = mpsc::channel();
    let mut out = Output {
        queue: null_mut(),
        sender: Box::new(tx),
        returned: rx,
        free: Vec::with_capacity(BUFFER_COUNT),
        frames,
        device_name: device.name,
        format: StreamFormat {
            sample_rate,
            channels,
            block_align: align,
        },
        rate_match_deferred,
    };
    unsafe {
        check(AudioQueueNewOutput(
            &format,
            buffer_done,
            (&mut *out.sender as *mut Sender<usize>).cast(),
            null(),
            null(),
            0,
            &mut out.queue,
        ))?;
        if !device_id.is_empty() {
            let uid = CString::new(device.id.as_str()).map_err(|e| e.to_string())?;
            let cf = CFStringCreateWithCString(null(), uid.as_ptr(), UTF8);
            if cf.is_null() {
                return Err("无法读取 CoreAudio 设备 UID".into());
            }
            let result = AudioQueueSetProperty(
                out.queue,
                u32::from_be_bytes(*b"aqcd"),
                (&cf as *const CfString).cast(),
                std::mem::size_of::<CfString>() as u32,
            );
            CFRelease(cf);
            check(result)?;
        }
        for _ in 0..BUFFER_COUNT {
            let mut buffer = null_mut();
            check(AudioQueueAllocateBuffer(
                out.queue,
                (frames * align) as u32,
                &mut buffer,
            ))?;
            out.free.push(buffer);
        }
    }
    Ok(out)
}
