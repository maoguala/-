:: ==========================================================
:: add_photoserver_portproxy.bat
:: 用途:在 Host A 上,把外部連進來的 19999~20001 port
::       轉發到 Host B(媒體伺服器)的對應 port,
::       專門給 SB照片伺服器(Python/Node後端)使用。
:: 這支腳本要在 Host A(有Wi-Fi網卡、做ICS分享那台)上執行。
:: ==========================================================

net session >nul 2>&1
if %errorLevel% neq 0 (
    echo 需要系統管理員權限,重新以管理員身份啟動...
    powershell -Command "Start-Process '%~f0' -Verb RunAs"
    exit /b
)

echo ==============================
echo 設定SB照片伺服器 Port轉發 (19999-20001)
echo ==============================

:: Host B 在ICS網段下的內網IP,如果之後IP有變動,改這裡就好
set HOSTB_IP=192.168.137.2

:: 先清掉舊的規則(避免重複設定造成衝突),重跑一次也不會出錯
for /L %%P in (19999,1,20001) do (
    netsh interface portproxy delete v4tov4 listenport=%%P listenaddress=0.0.0.0 >nul 2>&1
)

:: 建立新的轉發規則:外部連到 Host A 的 %%P port,轉給 Host B 相同的 port
for /L %%P in (19999,1,20001) do (
    netsh interface portproxy add v4tov4 ^
    listenaddress=0.0.0.0 ^
    listenport=%%P ^
    connectaddress=%HOSTB_IP% ^
    connectport=%%P
    echo 已設定轉發: 外部 port %%P -^> %HOSTB_IP%:%%P
)

:: 防火牆開放這個範圍(一次性規則,涵蓋整個範圍比較好管理)
netsh advfirewall firewall delete rule name="SBPhotoServer_19999-20001" >nul 2>&1
netsh advfirewall firewall add rule name="SBPhotoServer_19999-20001" dir=in action=allow protocol=TCP localport=19999-20001 profile=any

echo.
echo ==============================
echo 完成!目前所有portproxy規則如下:
echo ==============================
netsh interface portproxy show v4tov4

echo.
echo 別忘了:你家路由器那邊的 Port Forwarding,也要把 19999-20001 這個範圍
echo 轉發到 Host A 的內網IP(不是Host B),因為Host A才是負責二次轉發的機台。
echo.
pause
