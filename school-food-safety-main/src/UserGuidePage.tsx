import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Search, ArrowRight, ChevronDown, ChevronUp, CircleHelp, CheckCircle2, ShieldCheck, Lightbulb, AlertTriangle, Route, ClipboardList } from 'lucide-react';
import type { ViewRole } from './lib/store';
import './UserGuidePage.css';

type Topic = {
  id: string;
  title: string;
  summary: string;
  group: string;
  path?: string;
  steps: string[];
  notes?: string[];
  roles?: ViewRole[];
};
type Props = { role: ViewRole; availablePaths: string[] };

const topics: Topic[] = [
  { id:'start',title:'Bắt đầu sử dụng và chuyển trang',group:'Cơ bản',summary:'Làm quen menu, không gian làm việc và các nút thường dùng.',
    steps:['Đăng nhập bằng tài khoản được cấp và kiểm tra đúng không gian làm việc của mình.','Chọn một chức năng trong menu bên trái; trên điện thoại dùng thanh điều hướng và mục Thêm.','Kiểm tra tên trường, bếp hoặc phường đang quản lý trước khi nhập hoặc xác nhận dữ liệu.','Khi xuất hiện thông báo lỗi, đọc nội dung và kiểm tra lại thông tin bắt buộc trước khi thao tác tiếp.'],
    notes:['Các chức năng hiển thị khác nhau tùy vai trò và phạm vi được phân quyền.'] },
  { id:'overview',title:'Xem tổng quan',group:'Cơ bản',path:'/',summary:'Theo dõi các chỉ số và tiến trình bữa ăn trong phạm vi tài khoản.',
    steps:['Mở mục Tổng quan từ menu.','Kiểm tra trường hoặc đơn vị đang được hiển thị.','Xem các chỉ số, tình trạng thực đơn và tiến độ phục vụ; mở chức năng liên quan để xem chi tiết.'],
    notes:['Các số liệu chỉ phản ánh phạm vi và thời điểm dữ liệu được cập nhật.'] },
  { id:'parent-meal',title:'Theo dõi bữa ăn của con',group:'Phụ huynh',path:'/bua-an',roles:['parent'],summary:'Xem món ăn, thành phần, dinh dưỡng và bữa ăn theo ngày.',
    steps:['Mở Bữa ăn học đường.','Chọn ngày hoặc loại bữa ăn cần theo dõi nếu màn hình hỗ trợ.','Xem thực đơn và chi tiết món ăn, thành phần, định lượng được công bố.','Đối chiếu trạng thái cập nhật trước khi sử dụng thông tin.'],
    notes:['Thông tin dinh dưỡng ước tính không thay thế tư vấn chuyên môn.'] },
  { id:'parent-feedback',title:'Gửi phản ánh và góp ý',group:'Phụ huynh',path:'/phan-anh',roles:['parent'],summary:'Góp ý về thực đơn hoặc chất lượng bữa ăn.',
    steps:['Mở Phản ánh & góp ý.','Chọn loại phản ánh phù hợp, mô tả rõ ngày, bữa ăn và vấn đề.','Đính kèm ảnh nếu biểu mẫu cho phép, kiểm tra nội dung rồi gửi.','Theo dõi trạng thái tiếp nhận và phản hồi của nhà trường.'],
    notes:['Nếu có vấn đề khẩn cấp về an toàn thực phẩm, liên hệ trực tiếp nhà trường hoặc cơ quan có thẩm quyền.'] },
  { id:'menu',title:'Lập và theo dõi thực đơn',group:'Thực đơn',path:'/thuc-don',roles:['school_board','central_kitchen','school_kitchen','culture_social_office','school_receiver','meal_service_staff'],summary:'Kiểm tra thực đơn theo trường, ngày và nhóm tuổi.',
    steps:['Vào Thực đơn & bữa ăn.','Chọn đúng trường, ngày phục vụ và nhóm tuổi nếu có bộ lọc.','Kiểm tra danh sách món, định lượng và phiên bản thực đơn.','Thực hiện tạo hoặc gửi duyệt chỉ khi tài khoản có quyền; các tài khoản giám sát chỉ xem thông tin được phép.'],
    notes:['Thực đơn được lập riêng cho từng trường; món ăn có thể sử dụng công thức chung từ bếp được phân công.'] },
  { id:'dish',title:'Tạo món và kiểm tra dinh dưỡng',group:'Thực đơn',path:'/tao-mon',roles:['central_kitchen','school_kitchen'],summary:'Xây dựng công thức món theo nhóm tuổi và định lượng.',
    steps:['Mở Tạo món & dinh dưỡng.','Chọn đúng nhóm tuổi trước khi tạo hoặc chọn công thức.','Nhập nguyên liệu và định lượng, kiểm tra đơn vị tính và dữ liệu dinh dưỡng.','Lưu phiên bản rồi kiểm tra trạng thái trước khi đưa món vào thực đơn.'],
    notes:['Không sử dụng công thức của nhóm tuổi khác khi chưa kiểm tra định lượng.'] },
  { id:'approval',title:'Duyệt món từ bếp',group:'Thực đơn',path:'/duyet-mon',roles:['school_board'],summary:'Xem và quyết định đối với món do bếp gửi đến trường.',
    steps:['Mở Duyệt món từ bếp.','Kiểm tra công thức, nhóm tuổi, nguyên liệu và định lượng.','Xem thông tin phiên bản trước khi chấp thuận hoặc từ chối.','Ghi rõ lý do nếu từ chối và kiểm tra lại trạng thái sau thao tác.'],
    notes:['Quyền duyệt thuộc trường, không tự động thuộc bếp.'] },
  { id:'warehouse',title:'Quản lý lô và tồn kho',group:'Kho và nguyên liệu',path:'/quan-ly-kho',roles:['central_kitchen','school_kitchen','school_board','culture_social_office'],summary:'Theo dõi lô, tồn thực tế, hạn sử dụng và trạng thái cách ly.',
    steps:['Mở Quản lý kho và chọn đúng bếp được phân quyền.','Tìm lô theo mã, nguyên liệu hoặc trạng thái.','Kiểm tra lượng tồn, hạn dùng và chứng từ gốc trước khi thao tác.','Nếu lô không đạt hoặc quá hạn, thực hiện quy trình cách ly, xử lý theo quyền được cấp.'],
    notes:['BGH chỉ xem kho của bếp đặt tại trường mình; không xem kho nội bộ của bếp trung tâm.','Chỉ tài khoản bếp được ghi nhận các thao tác kho.'] },
  { id:'disposal',title:'Lập phiếu xử lý nguyên liệu quá hạn',group:'Kho và nguyên liệu',path:'/quan-ly-kho',roles:['central_kitchen','school_kitchen'],summary:'Lập phiếu xử lý, tải chứng từ và xác nhận ghi giảm tồn.',
    steps:['Xác định đúng lô đã quá hạn và đưa lô vào trạng thái cách ly theo quy trình.','Từ danh sách lô, mở Lập phiếu xử lý.','Nhập số phiếu, số lượng, lý do, phương án, tham chiếu chứng từ và người phụ trách.','Đính kèm biên bản hoặc ảnh thực tế, sau đó lưu phiếu nháp.','Mở phiếu nháp, kiểm tra chứng từ rồi chọn Xác nhận đã xử lý để hoàn tất ghi giảm tồn.'],
    notes:['Mỗi phiếu cần ít nhất một tệp trước khi hoàn tất; hỗ trợ PDF/JPG/PNG/WEBP, tối đa 8 MB mỗi tệp.','Không xác nhận nếu số lượng hoặc chứng từ chưa chính xác.'] },
  { id:'supplier',title:'Quản lý nhà cung cấp',group:'Kho và nguyên liệu',path:'/nha-cung-cap',roles:['central_kitchen','school_kitchen','school_board','culture_social_office'],summary:'Xem hồ sơ và trạng thái nhà cung cấp theo phạm vi bếp.',
    steps:['Mở Nhà cung cấp và kiểm tra bếp đang xem.','Tìm theo tên hoặc mã nhà cung cấp.','Nếu có quyền, thêm hoặc cập nhật thông tin liên hệ và hồ sơ liên quan.','Kiểm tra trạng thái hoạt động trước khi tạo nghiệp vụ mua hoặc nhập nguyên liệu.'],
    notes:['Không sử dụng nhà cung cấp không còn hoạt động cho nghiệp vụ mới.'] },
  { id:'supervision',title:'Theo dõi kiểm thực và an toàn bữa ăn',group:'Giám sát',path:'/giam-sat',summary:'Xem các mốc giám sát và hồ sơ liên quan đến bữa ăn.',
    steps:['Mở Giám sát & an toàn.','Chọn ngày và bữa ăn chính xác.','Theo dõi các mốc Xuất bếp → Đến trường → Ra món → Sẵn sàng phục vụ tùy mô hình bếp.','Mở hồ sơ hoặc bằng chứng của mốc cần xem; chỉ thực hiện xác nhận khi được phân quyền.'],
    notes:['Xác nhận quy trình không đồng nghĩa với kết luận tuyệt đối về an toàn thực phẩm.'] },
  { id:'legal',title:'Xem hồ sơ pháp lý của bếp',group:'Giám sát',path:'/ho-so-phap-ly',summary:'Tra cứu hồ sơ điều kiện hoạt động và chứng từ bếp.',
    steps:['Mở Hồ sơ pháp lý & điều kiện bếp.','Chọn bếp hoặc trường trong phạm vi cho phép.','Kiểm tra trạng thái, hiệu lực và tài liệu được công bố.','Nếu có quyền quản lý, cập nhật hồ sơ đúng nghiệp vụ và kiểm tra nội dung trước khi lưu.'] },
  { id:'ward',title:'Giám sát theo trường và địa bàn',group:'Quản lý',path:'/mon-da-duyet',roles:['culture_social_office'],summary:'Theo dõi món ăn được trường duyệt trong phạm vi phường.',
    steps:['Mở Món ăn trường đã duyệt.','Chọn trường cần theo dõi.','Lọc nhóm tuổi hoặc món ăn để đối chiếu thông tin.','Chỉ sử dụng dữ liệu nằm trong phạm vi quản lý được phân quyền.'] },
  { id:'schools',title:'Quản lý trường học',group:'Quản lý',path:'/quan-ly-truong',roles:['culture_social_office'],summary:'Theo dõi và quản lý trường thuộc địa bàn được giao.',
    steps:['Mở Quản lý trường học nếu menu có hiển thị.','Tìm trường và kiểm tra các thông tin quản lý.','Tạo hoặc chỉnh sửa thông tin khi tài khoản có quyền.','Kiểm tra liên kết đơn vị quản lý sau khi lưu.'] },
  { id:'users',title:'Quản lý học sinh và tài khoản',group:'Quản lý',path:'/quan-ly-hoc-sinh',roles:['school_board'],summary:'Kiểm tra dữ liệu học sinh trong trường.',
    steps:['Mở Quản lý học sinh.','Tìm học sinh theo các bộ lọc đang có.','Kiểm tra lớp và quan hệ phụ huynh liên kết.','Chỉ thay đổi hồ sơ thuộc phạm vi trường mình và xác nhận kết quả sau lưu.'],
    notes:['Không chia sẻ thông tin cá nhân của học sinh với tài khoản không có quyền.'] },
  { id:'stock-voucher',title:'Nhập, xuất và nhập hoàn nguyên liệu',group:'Kho và nguyên liệu',path:'/quan-ly-kho',roles:['central_kitchen','school_kitchen'],summary:'Lập chứng từ kho, kiểm nhận số lượng và cập nhật tồn thực tế.',
    steps:['Mở Quản lý kho và kiểm tra đúng bếp, lô nguyên liệu.','Chọn nghiệp vụ nhập, xuất hoặc nhập hoàn phù hợp với tình huống thực tế.','Nhập số phiếu, số lượng, người kiểm/giao/nhận và thông tin kiểm nhận bắt buộc.','Đính kèm chứng từ và hình ảnh theo yêu cầu của từng loại phiếu.','Đối chiếu thông tin và xác nhận; kiểm tra lại số lượng tồn và lịch sử chứng từ.'],
    notes:['Chỉ việc ghi sổ chứng từ hợp lệ mới làm thay đổi tồn kho; dữ liệu dự trù không tự động trừ kho.','Không nhập hoàn nguyên liệu đã sơ chế hoặc không còn bảo đảm điều kiện sử dụng.'] },
  { id:'journey',title:'Theo dõi bốn mốc vận hành bữa ăn',group:'Giám sát',path:'/giam-sat',roles:['central_kitchen','school_kitchen','school_board','school_receiver','meal_service_staff','culture_social_office'],summary:'Hiểu thứ tự xuất bếp, đến trường, ra món và sẵn sàng phục vụ.',
    steps:['Chọn đúng trường, ngày và bữa ăn cần theo dõi.','Kiểm tra mốc Xuất bếp do đơn vị bếp phụ trách.','Theo dõi mốc Đến trường khi đơn vị tiếp nhận xác nhận giao nhận.','Kiểm tra mốc Ra món khi bữa ăn được chuẩn bị để phục vụ.','Theo dõi mốc Sẵn sàng phục vụ và hồ sơ minh chứng liên quan.'],
    notes:['Thứ tự mốc phải phù hợp thực tế; chức năng xác nhận thay đổi theo vai trò và mô hình bếp.'] },
  { id:'qr',title:'Truy xuất QR suất ăn và món ăn',group:'Giám sát',path:'/ma-qr-suat-an',roles:['school_board','central_kitchen','school_kitchen','culture_social_office'],summary:'Kiểm tra liên kết món ăn, nguyên liệu và thông tin truy xuất.',
    steps:['Mở QR từng món ăn nếu chức năng xuất hiện trong menu.','Chọn trường, bữa ăn hoặc món cần truy xuất theo bộ lọc có sẵn.','Kiểm tra thông tin nguồn gốc và mối liên hệ với lô nguyên liệu.','Chỉ sử dụng mã QR của dữ liệu đã được hệ thống ghi nhận và cho phép công bố.'],
    notes:['QR hỗ trợ truy xuất thông tin, không thay thế kiểm thực và chứng từ gốc.'] },
  { id:'reports',title:'Theo dõi báo cáo tổng hợp',group:'Quản lý',path:'/bao-cao',roles:['school_board','central_kitchen','school_kitchen','culture_social_office'],summary:'Xem tổng hợp tiến độ và số liệu bữa ăn theo phạm vi phụ trách.',
    steps:['Mở Báo cáo tổng hợp.','Chọn thời gian, trường hoặc bếp nếu có bộ lọc tương ứng.','Đối chiếu tổng số suất, trạng thái thực đơn và các mốc vận hành.','Nếu dữ liệu chưa cập nhật, kiểm tra thời điểm ghi nhận và chứng từ gốc.'],
    notes:['Dữ liệu tổng hợp có thể thay đổi khi các đơn vị cập nhật bữa ăn.'] },
  { id:'accounts',title:'Quản lý tài khoản và phân quyền',group:'Quản lý',path:'/quan-ly-tai-khoan',roles:['school_board'],summary:'Kiểm tra tài khoản trong phạm vi quản lý của trường.',
    steps:['Mở Quản lý tài khoản.','Tìm tài khoản cần xem hoặc cập nhật.','Kiểm tra vai trò, trường được gán và trạng thái tài khoản.','Chỉ tạo hoặc thay đổi phân quyền khi được phép, sau đó xác minh lại phạm vi truy cập.'],
    notes:['Không chia sẻ mật khẩu hoặc thông tin xác thực.'] },
  { id:'kitchens',title:'Quản lý bếp và phân công',group:'Quản lý',path:'/quan-ly-bep',roles:['school_board'],summary:'Kiểm tra thông tin bếp phục vụ trường.',
    steps:['Mở Quản lý bếp nếu tài khoản có chức năng này.','Xem mô hình bếp tại trường hoặc bếp trung tâm liên quan.','Kiểm tra phân công phục vụ và trạng thái trước khi thay đổi.','Đối chiếu lại thông tin sau khi lưu nếu được cấp quyền thao tác.'] },
];

const groups = ['Cơ bản','Thực đơn','Kho và nguyên liệu','Giám sát','Quản lý','Phụ huynh'];

export default function UserGuidePage({role,availablePaths}:Props){
  const [search,setSearch] = useState('');
  const [group,setGroup] = useState('Tất cả');
  const [openId,setOpenId] = useState<string|null>('start');
  const allowed = useMemo(()=>new Set(availablePaths),[availablePaths]);
  const visible = useMemo(()=>topics.filter(topic=>
    (!topic.roles||topic.roles.includes(role)) &&
    (!topic.path||allowed.has(topic.path))),[role,allowed]);
  const filtered = useMemo(()=>visible.filter(topic=>{
    const matchesGroup=group==='Tất cả'||topic.group===group;
    const key=search.trim().toLocaleLowerCase('vi');
    return matchesGroup&&(!key||[topic.title,topic.summary,...topic.steps,...(topic.notes??[])].join(' ').toLocaleLowerCase('vi').includes(key));
  }),[visible,group,search]);
  const availableGroups=groups.filter(g=>visible.some(t=>t.group===g));
  const show=(id:string)=>{setGroup('Tất cả');setSearch('');setOpenId(id)};
  return <section className="user-guide" aria-label="Hướng dẫn sử dụng CanTinSo">
    <div className="user-guide__hero">
      <div className="user-guide__hero-icon"><BookOpen size={28}/></div>
      <div><span className="user-guide__eyebrow">CẨM NANG SỬ DỤNG CANTINSO</span><h2>Thao tác dễ hiểu, đúng quy trình</h2>
        <p>Tìm nhanh cách sử dụng từng chức năng. Nội dung được chọn theo quyền của tài khoản đang dùng.</p></div>
    </div>
    <div className="user-guide__quick">
      <div className="user-guide__quick-head"><Lightbulb size={18}/><strong>Bắt đầu từ đâu?</strong></div>
      <div className="user-guide__quick-links">
        {visible.filter(t=>['start','overview','warehouse','menu','parent-meal','supervision'].includes(t.id)).slice(0,4).map(t=>
          <button type="button" key={t.id} onClick={()=>show(t.id)}>{t.title}<ArrowRight size={15}/></button>)}
      </div>
    </div>
    <div className="user-guide__layout">
      <aside className="user-guide__filters" aria-label="Lọc hướng dẫn">
        <strong><Route size={17}/> Chủ đề</strong>
        {['Tất cả',...availableGroups].map(g=><button key={g} type="button" onClick={()=>setGroup(g)} className={group===g?'is-active':''} aria-pressed={group===g}>{g}<span>{g==='Tất cả'?visible.length:visible.filter(t=>t.group===g).length}</span></button>)}
        <div className="user-guide__filter-note"><ShieldCheck size={17}/><p>Chỉ hiển thị hướng dẫn dành cho những chức năng tài khoản của bạn có thể truy cập.</p></div>
      </aside>
      <div className="user-guide__content">
        <label className="user-guide__search"><Search size={19}/><input type="search" placeholder="Tìm hướng dẫn, ví dụ: xử lý quá hạn, duyệt món..." value={search} onChange={e=>setSearch(e.target.value)} aria-label="Tìm nội dung hướng dẫn"/></label>
        <div className="user-guide__results"><span>{filtered.length} nội dung hướng dẫn</span><small>Chọn một mục để xem từng bước thao tác</small></div>
        {filtered.length===0?<div className="user-guide__empty"><CircleHelp size={28}/><strong>Không tìm thấy hướng dẫn phù hợp</strong><p>Thử từ khóa khác hoặc chọn “Tất cả”.</p><button type="button" onClick={()=>{setGroup('Tất cả');setSearch('')}}>Xóa bộ lọc</button></div>:<div className="user-guide__topics">
          {filtered.map((topic,index)=>{
            const isOpen=openId===topic.id;
            return <article className={'user-guide__topic'+(isOpen?' is-open':'')} key={topic.id}>
              <button className="user-guide__topic-trigger" type="button" onClick={()=>setOpenId(isOpen?null:topic.id)} aria-expanded={isOpen} aria-controls={'guide-'+topic.id}>
                <span className="user-guide__number">{String(index+1).padStart(2,'0')}</span>
                <span className="user-guide__topic-label"><small>{topic.group}</small><strong>{topic.title}</strong><span>{topic.summary}</span></span>
                {isOpen?<ChevronUp size={18}/>:<ChevronDown size={18}/>}
              </button>
              {isOpen&&<div className="user-guide__details" id={'guide-'+topic.id}>
                <h3><ClipboardList size={18}/> Các bước thực hiện</h3>
                <ol>{topic.steps.map((step,i)=><li key={i}><span>{i+1}</span><p>{step}</p></li>)}</ol>
                {topic.notes?.length?<div className="user-guide__notice"><AlertTriangle size={17}/><div>{topic.notes.map((note,i)=><p key={i}>{note}</p>)}</div></div>:null}
                {topic.path&&allowed.has(topic.path)&&<Link className="user-guide__goto" to={topic.path}>Mở chức năng này <ArrowRight size={17}/></Link>}
              </div>}
            </article>
          })}
        </div>}
        <div className="user-guide__ending"><CheckCircle2 size={20}/><p><strong>Lưu ý khi thao tác:</strong> Luôn kiểm tra trường/bếp, ngày phục vụ, nhóm tuổi và thông tin trước khi xác nhận. Nếu cần hỗ trợ nghiệp vụ, liên hệ đơn vị quản lý trực tiếp.</p></div>
      </div>
    </div>
  </section>;
}
